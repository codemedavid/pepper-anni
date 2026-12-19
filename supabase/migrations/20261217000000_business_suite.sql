/*
  # Business Suite (Pepper Ani): seller attribution, bulk inventory, Google Sheets sync

  SAFETY
    - 100% additive and backward compatible: new tables / functions / one nullable column on `orders`.
      No existing row, column, policy, trigger or function is modified or dropped.
    - Every NEW table has RLS ENABLED with NO policies and client grants revoked => only service_role
      (the `business-admin` edge function, after verifying the admin session token) can read or write.
    - The orders trigger is exception-wrapped: checkout / order updates can never fail or slow down because
      of the Sheets sync (it only upserts one queue row; the HTTP call happens later via pg_cron + pg_net).
    - Feature flag: bsuite_config.enabled. Set to FALSE to switch the whole suite off for this deployment.

  SECRETS (provisioned at deploy time, never committed; see docs/business-suite/README.md)
    Vault  bsuite_dispatch_secret            shared secret: pg_cron dispatcher -> business-admin worker
    Edge   GOOGLE_SERVICE_ACCOUNT_JSON       service-account key used for the Google Sheets API
*/

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ===========================================================================
-- 1. Config singleton (feature flag + Google Sheets state)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.bsuite_config (
  id                     BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  enabled                BOOLEAN NOT NULL DEFAULT TRUE,
  function_base_url      TEXT CHECK (function_base_url IS NULL OR function_base_url LIKE 'https://%'),
  sheets_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
  sheets_spreadsheet_id  TEXT CHECK (sheets_spreadsheet_id IS NULL OR sheets_spreadsheet_id ~ '^[A-Za-z0-9_-]{20,128}$'),
  sheets_last_success_at TIMESTAMPTZ,
  sheets_last_attempt_at TIMESTAMPTZ,
  sheets_last_error      TEXT,
  sheets_lease_until     TIMESTAMPTZ,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.bsuite_config ENABLE ROW LEVEL SECURITY;
INSERT INTO public.bsuite_config (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

-- Reuse the edge-function base URL already configured for the protocol automation, when present.
DO $$
BEGIN
  IF to_regclass('public.protocol_config') IS NOT NULL THEN
    EXECUTE $q$
      UPDATE public.bsuite_config b
      SET function_base_url = p.function_base_url
      FROM public.protocol_config p
      WHERE b.id = TRUE AND p.id = TRUE AND b.function_base_url IS NULL AND p.function_base_url LIKE 'https://%'
    $q$;
  END IF;
END $$;

-- ===========================================================================
-- 2. Sellers + attribution (orders.seller_id is NULL for every existing order: historical orders are
--    never auto-assigned; they show as "Unattributed" until an admin assigns them).
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.sellers (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  code       TEXT UNIQUE CHECK (code IS NULL OR code ~ '^[A-Z0-9_-]{2,20}$'),
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.sellers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS seller_id UUID REFERENCES public.sellers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_orders_seller_id ON public.orders(seller_id) WHERE seller_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_updated_at ON public.orders(updated_at);

-- ===========================================================================
-- 3. Inventory activity log (no FK to products so history survives product deletion)
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.inventory_adjustments (
  id                BIGSERIAL PRIMARY KEY,
  batch_id          UUID NOT NULL,
  product_id        UUID NOT NULL,
  variation_id      UUID,
  product_name      TEXT,
  variation_name    TEXT,
  mode              TEXT NOT NULL CHECK (mode IN ('set', 'add')),
  previous_quantity INTEGER NOT NULL,
  new_quantity      INTEGER NOT NULL,
  delta             INTEGER GENERATED ALWAYS AS (new_quantity - previous_quantity) STORED,
  actor             TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_created ON public.inventory_adjustments(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_product ON public.inventory_adjustments(product_id, variation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_adjustments_batch ON public.inventory_adjustments(batch_id);
ALTER TABLE public.inventory_adjustments ENABLE ROW LEVEL SECURITY;

-- ===========================================================================
-- 4. Bulk stock update: all-or-nothing, row-locked, concurrency-safe.
--
--   p_changes: [{product_id, variation_id|null, mode: 'set'|'add', value: int, expected: int}]
--   'add'  -> new = current + value               (safe while customer orders deduct stock)
--   'set'  -> new = value, ONLY if current = expected (what the admin saw); else reported as a conflict
--
--   Rows are locked in the same order as tg_confirm_order / tg_cancel_order (variation id NULLS LAST,
--   product id) so a concurrent order confirmation can't deadlock with a bulk save.
--   Returns {status: 'ok', batch_id, applied[]} or {status: 'rejected', errors[], conflicts[]} (nothing saved).
--   p_batch_id (optional, client-generated) makes a save idempotent: retrying a save whose response was
--   lost (e.g. network timeout) returns the original result instead of applying "add" twice.
-- ===========================================================================
-- Earlier drafts of this (not yet released) migration had a 2-argument version; replace it cleanly.
DROP FUNCTION IF EXISTS public.bsuite_bulk_update_stock(JSONB, TEXT);
CREATE OR REPLACE FUNCTION public.bsuite_bulk_update_stock(p_changes JSONB, p_actor TEXT, p_batch_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c_uuid      CONSTANT TEXT := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  c_max_stock CONSTANT INTEGER := 1000000;
  v_batch     UUID := COALESCE(p_batch_id, gen_random_uuid());
  v_errors    JSONB := '[]'::jsonb;
  v_conflicts JSONB := '[]'::jsonb;
  v_pending   JSONB := '[]'::jsonb;
  v_applied   JSONB := '[]'::jsonb;
  v_seen      TEXT[] := ARRAY[]::TEXT[];
  rec         RECORD;
  p           JSONB;
  v_cur       INTEGER;
  v_new       INTEGER;
  v_value     INTEGER;
  v_pname     TEXT;
  v_vname     TEXT;
  v_key       TEXT;
BEGIN
  IF p_actor IS NULL OR btrim(p_actor) = '' OR char_length(p_actor) > 120 THEN
    RETURN jsonb_build_object('status', 'invalid', 'message', 'actor is required');
  END IF;
  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array' OR jsonb_array_length(p_changes) = 0 THEN
    RETURN jsonb_build_object('status', 'invalid', 'message', 'changes must be a non-empty array');
  END IF;
  IF jsonb_array_length(p_changes) > 500 THEN
    RETURN jsonb_build_object('status', 'invalid', 'message', 'at most 500 changes per save');
  END IF;

  -- Idempotency: serialize saves with the same batch id; a replay returns what was applied the first time.
  IF p_batch_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('bsuite_bulk_update_stock:' || p_batch_id::TEXT));
    IF EXISTS (SELECT 1 FROM inventory_adjustments WHERE batch_id = p_batch_id) THEN
      RETURN jsonb_build_object(
        'status', 'ok', 'batch_id', p_batch_id, 'duplicate', TRUE,
        'applied', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
                   'key', product_id::TEXT || ':' || COALESCE(variation_id::TEXT, ''),
                   'previous', previous_quantity, 'new', new_quantity))
          FROM inventory_adjustments WHERE batch_id = p_batch_id), '[]'::jsonb));
    END IF;
  END IF;

  -- Pass 1: validate + lock + compute (nothing is written yet).
  FOR rec IN
    SELECT lower(c->>'product_id')               AS pid,
           lower(NULLIF(c->>'variation_id', '')) AS vid,
           c->>'mode'                         AS mode,
           c->>'value'                        AS value_txt,
           c->>'expected'                     AS expected_txt
    FROM jsonb_array_elements(p_changes) AS t(c)
    ORDER BY 2 NULLS LAST, 1
  LOOP
    v_key := COALESCE(rec.pid, '') || ':' || COALESCE(rec.vid, '');

    IF rec.pid IS NULL OR rec.pid !~ c_uuid OR (rec.vid IS NOT NULL AND rec.vid !~ c_uuid) THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'invalid id');
      CONTINUE;
    END IF;
    IF v_key = ANY (v_seen) THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'duplicate change for the same item');
      CONTINUE;
    END IF;
    v_seen := v_seen || v_key;
    IF rec.mode IS NULL OR rec.mode NOT IN ('set', 'add') THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'mode must be set or add');
      CONTINUE;
    END IF;
    IF rec.value_txt IS NULL OR rec.value_txt !~ '^-?[0-9]{1,7}$' THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'value must be a whole number');
      CONTINUE;
    END IF;
    v_value := rec.value_txt::INTEGER;
    IF rec.mode = 'set' AND v_value < 0 THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'stock cannot be negative');
      CONTINUE;
    END IF;
    IF rec.mode = 'add' AND v_value <= 0 THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'quantity to add must be positive');
      CONTINUE;
    END IF;

    v_vname := NULL;
    IF rec.vid IS NOT NULL THEN
      SELECT v.stock_quantity, pr.name, v.name INTO v_cur, v_pname, v_vname
      FROM product_variations v JOIN products pr ON pr.id = v.product_id
      WHERE v.id = rec.vid::UUID AND v.product_id = rec.pid::UUID
      FOR UPDATE OF v;
    ELSE
      SELECT stock_quantity, name INTO v_cur, v_pname FROM products WHERE id = rec.pid::UUID FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'item no longer exists');
      CONTINUE;
    END IF;
    v_cur := COALESCE(v_cur, 0);

    IF rec.mode = 'set' THEN
      IF rec.expected_txt IS NULL OR rec.expected_txt !~ '^-?[0-9]{1,7}$' OR v_cur <> rec.expected_txt::INTEGER THEN
        v_conflicts := v_conflicts || jsonb_build_object(
          'key', v_key, 'product_id', rec.pid, 'variation_id', rec.vid,
          'expected', rec.expected_txt, 'current', v_cur);
        CONTINUE;
      END IF;
      v_new := v_value;
    ELSE
      v_new := v_cur + v_value;
    END IF;
    IF v_new < 0 OR v_new > c_max_stock THEN
      v_errors := v_errors || jsonb_build_object('key', v_key, 'error', 'resulting stock out of range');
      CONTINUE;
    END IF;

    v_pending := v_pending || jsonb_build_object(
      'key', v_key, 'pid', rec.pid, 'vid', rec.vid, 'mode', rec.mode,
      'prev', v_cur, 'new', v_new, 'pname', v_pname, 'vname', v_vname);
  END LOOP;

  IF jsonb_array_length(v_errors) > 0 OR jsonb_array_length(v_conflicts) > 0 THEN
    RETURN jsonb_build_object('status', 'rejected', 'errors', v_errors, 'conflicts', v_conflicts);
  END IF;

  -- Pass 2: apply (row locks from pass 1 are still held).
  FOR p IN SELECT value FROM jsonb_array_elements(v_pending)
  LOOP
    IF p->>'vid' IS NOT NULL THEN
      UPDATE product_variations SET stock_quantity = (p->>'new')::INTEGER WHERE id = (p->>'vid')::UUID;
    ELSE
      UPDATE products SET stock_quantity = (p->>'new')::INTEGER WHERE id = (p->>'pid')::UUID;
    END IF;
    INSERT INTO inventory_adjustments
      (batch_id, product_id, variation_id, product_name, variation_name, mode, previous_quantity, new_quantity, actor)
    VALUES
      (v_batch, (p->>'pid')::UUID, NULLIF(p->>'vid', '')::UUID, p->>'pname', p->>'vname', p->>'mode',
       (p->>'prev')::INTEGER, (p->>'new')::INTEGER, btrim(p_actor));
    v_applied := v_applied || jsonb_build_object('key', p->>'key', 'previous', (p->>'prev')::INTEGER, 'new', (p->>'new')::INTEGER);
  END LOOP;

  RETURN jsonb_build_object('status', 'ok', 'batch_id', v_batch, 'applied', v_applied);
END;
$$;

-- ===========================================================================
-- 5. Google Sheets sync: outbox queue + log
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.bsuite_sheets_queue (
  order_id        UUID PRIMARY KEY,           -- no FK: deleted orders must still be removed from the sheet
  version         BIGINT NOT NULL DEFAULT 1,  -- bumped on every change; ack only deletes the version it synced
  reason          TEXT NOT NULL DEFAULT 'update',
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error      TEXT,
  enqueued_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bsuite_sheets_queue_due ON public.bsuite_sheets_queue(next_attempt_at);
ALTER TABLE public.bsuite_sheets_queue ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.bsuite_sheets_log (
  id            BIGSERIAL PRIMARY KEY,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  level         TEXT NOT NULL CHECK (level IN ('info', 'error')),
  message       TEXT NOT NULL,
  orders_synced INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_bsuite_sheets_log_created ON public.bsuite_sheets_log(created_at DESC);
ALTER TABLE public.bsuite_sheets_log ENABLE ROW LEVEL SECURITY;

-- Upserts one queue row per changed order. Never raises.
CREATE OR REPLACE FUNCTION public.bsuite_enqueue_order_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM bsuite_config WHERE id = TRUE AND enabled AND sheets_enabled) THEN
    RETURN NULL;
  END IF;
  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  INSERT INTO bsuite_sheets_queue (order_id, reason)
  VALUES (v_id, lower(TG_OP))
  ON CONFLICT (order_id) DO UPDATE SET
    version         = bsuite_sheets_queue.version + 1,
    reason          = EXCLUDED.reason,
    attempts        = 0,
    next_attempt_at = NOW(),
    last_error      = NULL;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'bsuite_enqueue_order_sync failed for order %: %', v_id, SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_bsuite_sheets ON public.orders;
CREATE TRIGGER trg_orders_bsuite_sheets
  AFTER INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.bsuite_enqueue_order_sync();

-- Historical sync: queue every order (idempotent; duplicates collapse on order_id).
CREATE OR REPLACE FUNCTION public.bsuite_sheets_enqueue_all()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO bsuite_sheets_queue (order_id, reason)
  SELECT id, 'historical' FROM orders
  ON CONFLICT (order_id) DO UPDATE SET
    version         = bsuite_sheets_queue.version + 1,
    reason          = EXCLUDED.reason,
    attempts        = 0,
    next_attempt_at = NOW(),
    last_error      = NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Lease so only one worker writes to the spreadsheet at a time (prevents duplicate appends).
-- Returns the lease expiry as an ownership token (NULL when another worker holds it); release only
-- clears the lease if the caller still owns it. Earlier drafts of this unreleased migration had
-- different signatures, so they are replaced cleanly.
DROP FUNCTION IF EXISTS public.bsuite_sheets_claim(INTEGER);
DROP FUNCTION IF EXISTS public.bsuite_sheets_release();
CREATE OR REPLACE FUNCTION public.bsuite_sheets_claim(p_seconds INTEGER)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_until TIMESTAMPTZ;
BEGIN
  UPDATE bsuite_config
  SET sheets_lease_until = clock_timestamp() + make_interval(secs => LEAST(GREATEST(p_seconds, 10), 600)),
      sheets_last_attempt_at = NOW()
  WHERE id = TRUE AND (sheets_lease_until IS NULL OR sheets_lease_until < clock_timestamp())
  RETURNING sheets_lease_until INTO v_until;
  RETURN v_until;
END;
$$;

CREATE OR REPLACE FUNCTION public.bsuite_sheets_release(p_lease TIMESTAMPTZ)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE bsuite_config SET sheets_lease_until = NULL WHERE id = TRUE AND sheets_lease_until = p_lease;
$$;

-- Success: drop exactly the queue versions that were written (a change that arrived mid-run stays queued).
CREATE OR REPLACE FUNCTION public.bsuite_sheets_ack(p_items JSONB, p_message TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  DELETE FROM bsuite_sheets_queue q
  USING jsonb_to_recordset(COALESCE(p_items, '[]'::jsonb)) AS i(order_id UUID, version BIGINT)
  WHERE q.order_id = i.order_id AND q.version = i.version;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE bsuite_config SET sheets_last_success_at = NOW(), sheets_last_error = NULL WHERE id = TRUE;
  INSERT INTO bsuite_sheets_log (level, message, orders_synced)
  VALUES ('info', left(COALESCE(p_message, 'Synced'), 500), v_count);
  RETURN v_count;
END;
$$;

-- Failure: exponential backoff per order (1, 2, 4 ... 60 minutes), error kept for the dashboard.
CREATE OR REPLACE FUNCTION public.bsuite_sheets_fail(p_order_ids UUID[], p_error TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE bsuite_sheets_queue
  SET attempts        = attempts + 1,
      next_attempt_at = NOW() + make_interval(mins => LEAST(60, power(2, LEAST(attempts, 6))::INTEGER)),
      last_error      = left(p_error, 500)
  WHERE order_id = ANY (COALESCE(p_order_ids, ARRAY[]::UUID[]));
  UPDATE bsuite_config SET sheets_last_error = left(p_error, 500) WHERE id = TRUE;
  INSERT INTO bsuite_sheets_log (level, message, orders_synced) VALUES ('error', left(COALESCE(p_error, 'Sync failed'), 500), 0);
END;
$$;

-- Generate the dispatcher secret once (random, stored encrypted in Vault; nobody needs to know it).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'bsuite_dispatch_secret') THEN
    PERFORM vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'bsuite_dispatch_secret',
                                'Business suite: pg_cron -> business-admin worker shared secret');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not create Vault secret bsuite_dispatch_secret (create it manually): %', SQLERRM;
END $$;

-- Vault reader restricted to this feature's secrets.
CREATE OR REPLACE FUNCTION public.bsuite_get_secret(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = vault, public
AS $$
  SELECT decrypted_secret FROM vault.decrypted_secrets
  WHERE name = p_name AND name LIKE 'bsuite\_%' LIMIT 1;
$$;

-- Dispatcher (pg_cron, every minute): wake the worker only when there is due work and no live lease.
CREATE OR REPLACE FUNCTION public.bsuite_sheets_dispatch()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, net
AS $$
DECLARE
  v_cfg    bsuite_config%ROWTYPE;
  v_secret TEXT;
  v_url    TEXT;
BEGIN
  DELETE FROM bsuite_sheets_log WHERE created_at < NOW() - INTERVAL '30 days';

  SELECT * INTO v_cfg FROM bsuite_config WHERE id = TRUE;
  IF v_cfg.id IS NULL OR NOT v_cfg.enabled OR NOT v_cfg.sheets_enabled
     OR v_cfg.function_base_url IS NULL OR v_cfg.sheets_spreadsheet_id IS NULL THEN
    RETURN;
  END IF;
  IF v_cfg.sheets_lease_until IS NOT NULL AND v_cfg.sheets_lease_until > NOW() THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM bsuite_sheets_queue WHERE next_attempt_at <= NOW()) THEN
    RETURN;
  END IF;

  v_url := rtrim(v_cfg.function_base_url, '/') || '/business-admin';
  IF v_url NOT LIKE 'https://%' THEN
    RAISE WARNING 'bsuite_sheets_dispatch: refusing non-https url %', v_url;
    RETURN;
  END IF;
  v_secret := public.bsuite_get_secret('bsuite_dispatch_secret');
  IF v_secret IS NULL OR v_secret = '' THEN
    RAISE WARNING 'bsuite_sheets_dispatch: Vault secret bsuite_dispatch_secret is missing';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', v_secret),
    body    := jsonb_build_object('action', 'worker.run'),
    timeout_milliseconds := 120000
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'bsuite_sheets_dispatch failed: %', SQLERRM;
END;
$$;

-- ===========================================================================
-- 6. Lock everything down to service_role
-- ===========================================================================
REVOKE ALL ON public.bsuite_config, public.sellers, public.inventory_adjustments,
              public.bsuite_sheets_queue, public.bsuite_sheets_log
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bsuite_config, public.sellers, public.inventory_adjustments,
             public.bsuite_sheets_queue, public.bsuite_sheets_log
  TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.inventory_adjustments_id_seq, public.bsuite_sheets_log_id_seq TO service_role;

REVOKE ALL ON FUNCTION public.bsuite_bulk_update_stock(JSONB, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_enqueue_order_sync() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_sheets_enqueue_all() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_sheets_claim(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_sheets_release(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_sheets_ack(JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_sheets_fail(UUID[], TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_get_secret(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bsuite_sheets_dispatch() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.bsuite_bulk_update_stock(JSONB, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_sheets_enqueue_all() TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_sheets_claim(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_sheets_release(TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_sheets_ack(JSONB, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_sheets_fail(UUID[], TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_get_secret(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.bsuite_sheets_dispatch() TO service_role;

-- ===========================================================================
-- 7. Schedule the dispatcher
-- ===========================================================================
DO $$
BEGIN
  PERFORM cron.unschedule('bsuite-sheets-sync')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bsuite-sheets-sync');
END $$;
SELECT cron.schedule('bsuite-sheets-sync', '* * * * *', $$SELECT public.bsuite_sheets_dispatch();$$);
