// business-admin: Business Management suite API for the Pepper Ani admin dashboard.
//
// Deploy with `verify_jwt = false`: the browser sends the anon key, and this function verifies the signed
// admin session token from the `x-session-token` header itself (same scheme as protocol-admin). Every
// action except `worker.run` requires a valid admin token, and is refused while the seeded admin password
// still has to be rotated. `worker.run` is only accepted from pg_cron with the Vault dispatch secret.
//
// Customer data (names, phones, addresses) is only ever returned to verified admins.
//
// Actions (POST JSON { action, ...params, actor? }):
//   ping                                     -> { enabled, sheets_enabled }
//   catalog                                  -> { products, variations, categories, sellers }
//   orders.page { offset?, limit? }          -> { orders, next_offset }
//   orders.assign_seller { order_ids, seller_id|null } -> { updated }
//   orders.confirm { order_id }              -> { ok } | 409 { ok:false, error }   (atomic stock deduction)
//   orders.cancel  { order_id }              -> { ok } | 409                        (atomic restock)
//   orders.set_payment_status { order_id, payment_status } -> { order }
//   sellers.save { id?, name, code?, active? } -> { seller }
//   inventory.bulk_update { changes }        -> { status:'ok', applied } | 409 { status:'rejected', errors, conflicts }
//   inventory.log { offset?, limit?, product_id? } -> { entries, total }
//   sheets.status | sheets.save { spreadsheet?, enabled? } | sheets.test | sheets.enqueue_all
//   sheets.sync_now | sheets.logs
//   worker.run (x-dispatch-secret)           -> WorkerResult
import { admin, errorJson, json, preflight, readJson, safeEqual, sessionTokenFrom } from "../_shared/http.ts";
import { requireAdmin } from "../_shared/session.ts";
import {
  actorFrom,
  assignSeller,
  bulkUpdateStock,
  catalog,
  inventoryLog,
  ordersPage,
  saveSeller,
  saveTracking,
  setOrderStatus,
  setPaymentStatus,
  transitionOrder,
} from "./data.ts";
import { runWorker, sheetsEnqueueAll, sheetsLogs, sheetsSave, sheetsStatus, sheetsSyncNow, sheetsTest } from "./sheets.ts";

type Body = Record<string, unknown>;
type Handler = (body: Body, actor: string) => Promise<Response>;

/**
 * Core order management used by the existing Orders / Inventory / Sales Analytics screens. These keep
 * working when the Business Management flag is off, because browsers no longer read `orders` directly.
 */
const CORE_ORDER_ACTIONS = new Set([
  "orders.page",
  "orders.confirm",
  "orders.cancel",
  "orders.set_status",
  "orders.save_tracking",
  "orders.set_payment_status",
]);

const ADMIN_ACTIONS: Record<string, Handler> = {
  catalog: () => catalog(),
  "orders.page": (b) => ordersPage(b),
  "orders.assign_seller": (b) => assignSeller(b),
  "orders.confirm": (b, actor) => transitionOrder(b, "confirm", actor),
  "orders.cancel": (b, actor) => transitionOrder(b, "cancel", actor),
  "orders.set_payment_status": (b) => setPaymentStatus(b),
  "orders.set_status": (b, actor) => setOrderStatus(b, actor),
  "orders.save_tracking": (b) => saveTracking(b),
  "sellers.save": (b) => saveSeller(b),
  "inventory.bulk_update": (b, actor) => bulkUpdateStock(b, actor),
  "inventory.log": (b) => inventoryLog(b),
  "sheets.status": () => sheetsStatus(),
  "sheets.save": (b) => sheetsSave(b),
  "sheets.test": () => sheetsTest(),
  "sheets.enqueue_all": () => sheetsEnqueueAll(),
  "sheets.sync_now": () => sheetsSyncNow(),
  "sheets.logs": () => sheetsLogs(),
};

async function suiteFlags(): Promise<{ enabled: boolean; sheets_enabled: boolean } | null> {
  const { data, error } = await admin.from("bsuite_config").select("enabled,sheets_enabled").eq("id", true).maybeSingle();
  if (error || !data) return null; // migration not applied yet => suite unavailable
  return data as { enabled: boolean; sheets_enabled: boolean };
}

async function workerAuthorized(req: Request): Promise<boolean> {
  const provided = req.headers.get("x-dispatch-secret");
  if (!provided) return false;
  const { data } = await admin.rpc("bsuite_get_secret", { p_name: "bsuite_dispatch_secret" });
  return typeof data === "string" && safeEqual(provided, data);
}

async function adminGate(req: Request): Promise<Response | null> {
  const session = await requireAdmin(sessionTokenFrom(req));
  if (!session) return errorJson("Your admin session has expired. Please log in again.", 401);
  const { data: cred } = await admin.from("admin_credentials").select("must_rotate").eq("id", true).maybeSingle();
  if (cred?.must_rotate !== false) return errorJson("Change the admin password first", 403);
  return null;
}

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return errorJson("Method not allowed", 405);

  const body = await readJson<Body>(req);
  const action = typeof body.action === "string" ? body.action : "";

  try {
    if (action === "worker.run") {
      if (!(await workerAuthorized(req))) return errorJson("Unauthorized", 401);
      return json(await runWorker(false));
    }

    const denied = await adminGate(req);
    if (denied) return denied;

    const flags = await suiteFlags();
    if (action === "ping") return json({ enabled: flags?.enabled === true, sheets_enabled: flags?.sheets_enabled === true });
    const isCore = CORE_ORDER_ACTIONS.has(action) && (action !== "orders.page" || body.columns === "full");
    if (!flags?.enabled && !isCore) return errorJson("Business Management is not enabled for this store", 404);

    const handler = ADMIN_ACTIONS[action];
    if (!handler) return errorJson("Unknown action", 400);
    return await handler(body, actorFrom(body));
  } catch (e) {
    console.error(`business-admin ${action} failed:`, e instanceof Error ? e.message : e);
    return errorJson("Something went wrong. Please try again.", 500);
  }
});
