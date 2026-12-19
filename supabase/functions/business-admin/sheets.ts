// business-admin: Google Sheets live sync (settings + background worker).
//
// Flow: orders INSERT/UPDATE/DELETE -> trigger upserts bsuite_sheets_queue (never blocks checkout)
//       -> pg_cron every minute -> bsuite_sheets_dispatch() -> POST worker.run (x-dispatch-secret)
//       -> runWorker(): lease, read due queue rows, upsert rows by stable id, rebuild summaries, ack/fail.
// The database stays the source of truth; the sheet is a mirror that is reconciled on every change.
import { admin, errorJson, json, SUPABASE_URL } from "../_shared/http.ts";
import { GoogleApiError, getAccessToken, loadServiceAccount, SheetsClient } from "../_shared/google.ts";
import {
  DAILY_SUMMARY_HEADERS,
  ORDER_COLUMNS,
  ORDER_ITEM_SHEET_HEADERS,
  ORDER_SHEET_HEADERS,
  PRODUCT_SUMMARY_HEADERS,
  dailySummary,
  normalizeOrder,
  orderItemSheetRows,
  orderSheetRow,
  productSummary,
  sanitizeCell,
  type SalesOrder,
} from "../_shared/salesCore.ts";
import { SHEET_TITLES, a1, columnLetter, planUpsert, type DesiredRow, type SheetCell } from "../_shared/sheetsPlan.ts";

type Body = Record<string, unknown>;

// Longer than the edge function's maximum wall-clock time, so a lease can't expire under a live run.
const LEASE_SECONDS = 600;
const BATCH_SIZE = 300;
// Keep claiming batches within one run until this much time has passed (well under the edge
// function's wall-clock limit), so a historical sync of thousands of orders finishes in a few runs.
const RUN_BUDGET_MS = 90_000;
const ID_CHUNK = 150;
const PAGE = 1000;
const MAX_ORDERS_FOR_SUMMARY = 200_000;
const SPREADSHEET_ID_RE = /^[A-Za-z0-9_-]{20,128}$/;

interface SheetsConfig {
  enabled: boolean;
  sheets_enabled: boolean;
  sheets_spreadsheet_id: string | null;
  sheets_last_success_at: string | null;
  sheets_last_attempt_at: string | null;
  sheets_last_error: string | null;
  function_base_url: string | null;
}

/** Accepts a full Google Sheets URL or a bare spreadsheet id. */
export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  const fromUrl = trimmed.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/)?.[1];
  const id = fromUrl ?? trimmed;
  return SPREADSHEET_ID_RE.test(id) ? id : null;
}

const spreadsheetUrl = (id: string | null) => (id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : null);
const errMessage = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 480);

async function loadConfig(): Promise<SheetsConfig | null> {
  const { data } = await admin
    .from("bsuite_config")
    .select(
      "enabled,sheets_enabled,sheets_spreadsheet_id,sheets_last_success_at,sheets_last_attempt_at,sheets_last_error,function_base_url",
    )
    .eq("id", true)
    .maybeSingle();
  return (data as SheetsConfig | null) ?? null;
}

// ---------------------------------------------------------------------------
// Settings actions
// ---------------------------------------------------------------------------

export async function sheetsStatus(): Promise<Response> {
  const cfg = await loadConfig();
  if (!cfg) return errorJson("Business suite is not installed", 404);
  const sa = loadServiceAccount();
  const [pending, failing] = await Promise.all([
    admin.from("bsuite_sheets_queue").select("order_id", { count: "exact", head: true }),
    admin.from("bsuite_sheets_queue").select("order_id", { count: "exact", head: true }).gt("attempts", 0),
  ]);
  return json({
    enabled: cfg.sheets_enabled,
    spreadsheet_id: cfg.sheets_spreadsheet_id,
    spreadsheet_url: spreadsheetUrl(cfg.sheets_spreadsheet_id),
    credentials_configured: sa !== null,
    // The e-mail is not secret: the owner must share the spreadsheet with it.
    service_account_email: sa?.client_email ?? null,
    last_success_at: cfg.sheets_last_success_at,
    last_attempt_at: cfg.sheets_last_attempt_at,
    last_error: cfg.sheets_last_error,
    pending: pending.count ?? 0,
    failing: failing.count ?? 0,
  });
}

function settingsPatch(body: Body): Record<string, unknown> | string {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.spreadsheet === "string") {
    if (body.spreadsheet.trim() === "") {
      patch.sheets_spreadsheet_id = null;
      patch.sheets_enabled = false;
    } else {
      const id = parseSpreadsheetId(body.spreadsheet);
      if (!id) return "That doesn't look like a Google Sheets link";
      patch.sheets_spreadsheet_id = id;
    }
  }
  if (typeof body.enabled === "boolean" && patch.sheets_enabled === undefined) patch.sheets_enabled = body.enabled;
  return patch;
}

export async function sheetsSave(body: Body): Promise<Response> {
  const patch = settingsPatch(body);
  if (typeof patch === "string") return errorJson(patch);
  const cfg = await loadConfig();
  if (!cfg) return errorJson("Business suite is not installed", 404);
  const nextId = "sheets_spreadsheet_id" in patch ? patch.sheets_spreadsheet_id : cfg.sheets_spreadsheet_id;
  if (patch.sheets_enabled === true && !nextId) return errorJson("Add the spreadsheet link first");
  if (!cfg.function_base_url) patch.function_base_url = `${SUPABASE_URL.replace(/\/$/, "")}/functions/v1`;
  const { error } = await admin.from("bsuite_config").update(patch).eq("id", true);
  if (error) {
    console.error("business-admin sheets.save:", error.message);
    return errorJson("Could not save settings", 500);
  }
  // Changes made while sync was off (or a brand-new spreadsheet) are not in the sheet yet: queue every
  // order. The upsert by Order ID keeps this idempotent, so nothing is duplicated.
  const willSync = patch.sheets_enabled ?? cfg.sheets_enabled;
  const turnedOn = patch.sheets_enabled === true && !cfg.sheets_enabled;
  const sheetChanged = Boolean(nextId) && nextId !== cfg.sheets_spreadsheet_id;
  if (willSync && (turnedOn || sheetChanged)) {
    const { error: queueError } = await admin.rpc("bsuite_sheets_enqueue_all");
    if (queueError) console.error("business-admin sheets.save enqueue_all:", queueError.message);
  }
  return sheetsStatus();
}

export async function sheetsTest(): Promise<Response> {
  const cfg = await loadConfig();
  if (!cfg?.sheets_spreadsheet_id) return errorJson("Add the spreadsheet link first");
  const sa = loadServiceAccount();
  if (!sa) return errorJson("Google credentials are not configured on the server (GOOGLE_SERVICE_ACCOUNT_JSON)");
  try {
    const client = new SheetsClient(cfg.sheets_spreadsheet_id, await getAccessToken(sa));
    const meta = await ensureWorksheets(client);
    return json({ ok: true, title: meta.title, worksheets: Object.values(SHEET_TITLES) });
  } catch (e) {
    return json({ ok: false, error: errMessage(e) }, e instanceof GoogleApiError ? 502 : 500);
  }
}

export async function sheetsEnqueueAll(): Promise<Response> {
  const { data, error } = await admin.rpc("bsuite_sheets_enqueue_all");
  if (error) {
    console.error("business-admin sheets.enqueue_all:", error.message);
    return errorJson("Could not queue historical orders", 500);
  }
  return json({ queued: data ?? 0 });
}

export async function sheetsLogs(): Promise<Response> {
  const [logs, failing] = await Promise.all([
    admin
      .from("bsuite_sheets_log")
      .select("id,created_at,level,message,orders_synced")
      .order("created_at", { ascending: false })
      .limit(50),
    admin
      .from("bsuite_sheets_queue")
      .select("order_id,attempts,last_error,next_attempt_at")
      .gt("attempts", 0)
      .order("next_attempt_at")
      .limit(20),
  ]);
  return json({ logs: logs.data ?? [], failing: failing.data ?? [] });
}

/** Manual "Sync now": retries failed items immediately and runs the worker in this request. */
export async function sheetsSyncNow(): Promise<Response> {
  await admin.from("bsuite_sheets_queue").update({ next_attempt_at: new Date().toISOString() }).gt("attempts", 0);
  const result = await runWorker(true);
  return result.status === "error" ? json({ ...result, error: result.message }, 502) : json(result);
}

// ---------------------------------------------------------------------------
// Worker
// ---------------------------------------------------------------------------

export interface WorkerResult {
  status: "ok" | "skipped" | "busy" | "error";
  synced?: number;
  message?: string;
}

interface QueueItem {
  order_id: string;
  version: number;
}

async function dueItems(): Promise<QueueItem[]> {
  const { data, error } = await admin
    .from("bsuite_sheets_queue")
    .select("order_id,version")
    .lte("next_attempt_at", new Date().toISOString())
    .order("enqueued_at")
    .limit(BATCH_SIZE);
  if (error) throw new Error(`queue read failed: ${error.message}`);
  return (data ?? []) as QueueItem[];
}

/** An error already written to the sync log (by bsuite_sheets_fail), so the run must not log it again. */
class LoggedSyncError extends Error {}

async function failAndThrow(ids: string[], e: unknown): Promise<never> {
  const message = errMessage(e);
  await admin.rpc("bsuite_sheets_fail", { p_order_ids: ids, p_error: message });
  throw new LoggedSyncError(message);
}

async function openClient(spreadsheetId: string): Promise<SheetsClient> {
  const sa = loadServiceAccount();
  if (!sa) throw new Error("Google credentials are not configured on the server (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const client = new SheetsClient(spreadsheetId, await getAccessToken(sa));
  await ensureWorksheets(client);
  return client;
}

/** Sends due batches until the queue is empty or the time budget is used. Acks each batch as it lands. */
async function drainQueue(client: SheetsClient, startedAt: number): Promise<number> {
  const sellers = await sellerNames();
  let synced = 0;
  while (Date.now() - startedAt < RUN_BUDGET_MS) {
    const batch = await dueItems();
    if (batch.length === 0) break;
    const ids = batch.map((b) => b.order_id);
    try {
      await syncOrders(client, ids, sellers);
    } catch (e) {
      await failAndThrow(ids, e);
    }
    const { error: ackError } = await admin.rpc("bsuite_sheets_ack", {
      p_items: batch,
      p_message: `Synced ${ids.length} order(s)`,
    });
    // Rows were written; an ack failure only means these orders are re-sent (idempotently) next run.
    if (ackError) throw new Error(`Synced, but could not mark orders as done: ${ackError.message}`);
    synced += ids.length;
    if (batch.length < BATCH_SIZE) break;
  }
  return synced;
}

export async function runWorker(forceSummaries = false): Promise<WorkerResult> {
  const cfg = await loadConfig();
  if (!cfg?.enabled || !cfg.sheets_enabled || !cfg.sheets_spreadsheet_id) {
    return { status: "skipped", message: "Google Sheets sync is turned off" };
  }
  const { data: lease } = await admin.rpc("bsuite_sheets_claim", { p_seconds: LEASE_SECONDS });
  if (!lease) return { status: "busy", message: "Another sync is running. Try again in a minute." };

  const startedAt = Date.now();
  try {
    const due = await dueItems();
    if (due.length === 0 && !forceSummaries) return { status: "ok", synced: 0 };
    let client: SheetsClient;
    try {
      client = await openClient(cfg.sheets_spreadsheet_id);
    } catch (e) {
      // e.g. missing credentials or sharing removed: back off instead of retrying every minute.
      if (due.length > 0) await failAndThrow(due.map((d) => d.order_id), e);
      throw e;
    }
    const synced = await drainQueue(client, startedAt);
    await rebuildSummaries(client);
    const message = synced > 0 ? `Synced ${synced} order(s)` : "Summaries refreshed";
    return { status: "ok", synced, message };
  } catch (e) {
    const message = errMessage(e);
    console.error("business-admin worker:", message);
    if (!(e instanceof LoggedSyncError)) {
      await admin.from("bsuite_config").update({ sheets_last_error: message.slice(0, 500) }).eq("id", true);
      await admin.from("bsuite_sheets_log").insert({ level: "error", message: message.slice(0, 500) });
    }
    return { status: "error", message };
  } finally {
    await admin.rpc("bsuite_sheets_release", { p_lease: lease });
  }
}

const HEADERS: Record<string, readonly string[]> = {
  [SHEET_TITLES.orders]: ORDER_SHEET_HEADERS,
  [SHEET_TITLES.items]: ORDER_ITEM_SHEET_HEADERS,
  [SHEET_TITLES.daily]: DAILY_SUMMARY_HEADERS,
  [SHEET_TITLES.products]: PRODUCT_SUMMARY_HEADERS,
};

/** Creates missing worksheets and (re)writes their header rows. Returns the sheet metadata. */
async function ensureWorksheets(client: SheetsClient) {
  const meta = await client.getMeta();
  const existing = new Set(meta.sheets.map((s) => s.title));
  const missing = Object.keys(HEADERS).filter((t) => !existing.has(t));
  await client.addSheets(missing);
  await client.batchUpdateValues(
    Object.entries(HEADERS).map(([title, headers]) => ({
      range: a1(title, `A1:${columnLetter(headers.length)}1`),
      values: [[...headers]],
    })),
  );
  return missing.length > 0 ? await client.getMeta() : meta;
}

async function sellerNames(): Promise<Map<string, string>> {
  const { data } = await admin.from("sellers").select("id,name");
  return new Map(((data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
}

async function loadOrdersByIds(ids: string[]): Promise<SalesOrder[]> {
  const out: SalesOrder[] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await admin.from("orders").select(ORDER_COLUMNS).in("id", ids.slice(i, i + ID_CHUNK));
    if (error) throw new Error(`orders read failed: ${error.message}`);
    out.push(...(data ?? []).map(normalizeOrder));
  }
  return out;
}

async function loadAllOrders(): Promise<SalesOrder[]> {
  const out: SalesOrder[] = [];
  for (let offset = 0; offset < MAX_ORDERS_FOR_SUMMARY; offset += PAGE) {
    const { data, error } = await admin
      .from("orders")
      .select(ORDER_COLUMNS)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE - 1);
    if (error) throw new Error(`orders read failed: ${error.message}`);
    out.push(...(data ?? []).map(normalizeOrder));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

interface UpsertTarget {
  title: string;
  width: number;
  /** Column holding the order id of each row: A for Orders, B for Order Items. */
  ownerColumn: "A" | "B";
}

async function applyUpsert(client: SheetsClient, t: UpsertTarget, scope: Set<string>, desired: DesiredRow[]) {
  const meta = await client.getMeta();
  const sheet = meta.sheets.find((s) => s.title === t.title);
  if (!sheet) throw new Error(`worksheet "${t.title}" is missing`);
  const existing = await client.getValues(a1(t.title, `A2:${t.ownerColumn}`));
  const keys = existing.map((r) => r[0] ?? "");
  const owners = t.ownerColumn === "A" ? keys : existing.map((r) => r[1] ?? "");
  const plan = planUpsert(keys, owners, scope, desired);
  const last = columnLetter(t.width);
  await client.deleteRows(sheet.sheetId, plan.deleteRows);
  await client.batchUpdateValues(
    plan.updates.map((u) => ({ range: a1(t.title, `A${u.row}:${last}${u.row}`), values: [u.values] })),
  );
  await client.append(a1(t.title, `A1:${last}1`), plan.appends);
}

async function syncOrders(client: SheetsClient, ids: string[], sellers: Map<string, string>): Promise<void> {
  const orders = await loadOrdersByIds(ids);
  const scope = new Set(ids); // includes deleted orders, so their rows are removed
  const sellerOf = (o: SalesOrder) => (o.sellerId ? (sellers.get(o.sellerId) ?? null) : null);

  const orderRows: DesiredRow[] = orders.map((o) => ({ key: o.id, values: orderSheetRow(o, sellerOf(o)) }));
  await applyUpsert(client, { title: SHEET_TITLES.orders, width: ORDER_SHEET_HEADERS.length, ownerColumn: "A" }, scope, orderRows);

  const itemRows: DesiredRow[] = orders.flatMap((o) =>
    orderItemSheetRows(o, sellerOf(o)).map((values) => ({ key: String(values[0]), values })),
  );
  await applyUpsert(client, { title: SHEET_TITLES.items, width: ORDER_ITEM_SHEET_HEADERS.length, ownerColumn: "B" }, scope, itemRows);
}

async function rewriteSheet(client: SheetsClient, title: string, width: number, rows: SheetCell[][]): Promise<void> {
  const last = columnLetter(width);
  await client.clear(a1(title, `A2:${last}`));
  if (rows.length > 0) {
    await client.batchUpdateValues([{ range: a1(title, `A2:${last}${rows.length + 1}`), values: rows }]);
  }
}

const pct = (ratio: number) => Math.round(ratio * 10000) / 100;

async function rebuildSummaries(client: SheetsClient): Promise<void> {
  const all = await loadAllOrders();
  const daily = dailySummary(all).map((d) => [
    d.day,
    d.orders,
    d.units,
    d.subtotal,
    d.discounts,
    d.shipping,
    d.revenue,
    d.avgOrderValue,
    d.voided,
  ]);
  const products = productSummary(all).map((p) => [
    sanitizeCell(p.productName),
    sanitizeCell(p.variationName),
    p.units,
    p.revenue,
    pct(p.share),
    p.orders,
    p.lastSold,
  ]);
  await rewriteSheet(client, SHEET_TITLES.daily, DAILY_SUMMARY_HEADERS.length, daily);
  await rewriteSheet(client, SHEET_TITLES.products, PRODUCT_SUMMARY_HEADERS.length, products);
}
