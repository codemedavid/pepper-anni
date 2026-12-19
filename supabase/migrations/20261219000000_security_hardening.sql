/*
  # Security hardening (safe, non-breaking)

  Every change below was checked against what the live website and edge functions actually use:

  1. Storage: drop the "Public Insert / Update / Select" policies on storage.objects.
     The website uploads images to ImageKit, the public buckets are empty, and protocol files use
     signed upload/download URLs (which do not need these policies). Without this, anyone with the
     public key could upload, overwrite or list files in every public bucket.
     Public-bucket files stay readable through their public URLs (that path does not use RLS).

  2. notify_telegram_order() is a trigger function: nobody needs to call it over the API.

  3. Pin search_path on the two trigger helpers flagged by the Supabase linter.

  4. get_order_details(): the order-tracking lookup matched any prefix of the order id, so an empty or
     one-character input returned someone's order. It now needs at least 8 characters of an order id
     (hex digits and dashes only), and LIKE wildcards in the input can no longer widen the match.
     It still returns no customer details (no name, email, phone or address).
*/

-- 1. Storage
DROP POLICY IF EXISTS "Public Insert" ON storage.objects;
DROP POLICY IF EXISTS "Public Update" ON storage.objects;
DROP POLICY IF EXISTS "Public Select" ON storage.objects;

-- 2. Trigger-only function
REVOKE EXECUTE ON FUNCTION public.notify_telegram_order() FROM PUBLIC, anon, authenticated;

-- 3. Fixed search_path
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.protocols_bump_version() SET search_path = public;

-- 4. Order tracking lookup
CREATE OR REPLACE FUNCTION public.get_order_details(order_id_input text)
RETURNS TABLE(id uuid, order_status text, payment_status text, tracking_number text, shipping_provider text,
              shipping_note text, total_price numeric, shipping_fee numeric, order_items jsonb,
              created_at timestamp with time zone)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_input text := lower(btrim(COALESCE(order_id_input, '')));
BEGIN
  IF char_length(v_input) < 8 OR char_length(v_input) > 36 OR v_input !~ '^[0-9a-f-]+$' THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT o.id, o.order_status, o.payment_status, o.tracking_number,
         o.shipping_provider, o.shipping_note, o.total_price, o.shipping_fee,
         o.order_items, o.created_at
  FROM orders o
  WHERE left(o.id::text, char_length(v_input)) = v_input
  LIMIT 1;
END;
$function$;
