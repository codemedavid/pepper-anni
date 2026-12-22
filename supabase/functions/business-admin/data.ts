// business-admin: data actions (catalog, orders, sellers, inventory). All callers are verified admins.
import { admin, errorJson, json } from "../_shared/http.ts";
import { canChangeOrderStatus, ORDER_COLUMNS, ORDER_STATUSES, PAYMENT_STATUSES } from "../_shared/salesCore.ts";

type Body = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

const ORDERS_PAGE_MAX = 1000;
const ASSIGN_MAX = 500;
const LOG_PAGE_MAX = 200;
const SELLER_CODE_RE = /^[A-Z0-9_-]{2,20}$/;
const SHIPPING_PROVIDERS_MAX = 40;
const TRACKING_MAX = 120;
const NOTE_MAX = 1000;

/** Replaces ASCII control characters (tabs, newlines, NUL...) with `replacement`. */
const stripControl = (v: string, replacement = ""): string =>
  Array.from(v, (ch) => (ch.charCodeAt(0) < 32 ? replacement : ch)).join("");

const intOr = (v: unknown, fallback: number): number => (Number.isInteger(v) ? (v as number) : fallback);

/** Admin display name sent by the dashboard ("who did this"); there is one shared admin password. */
export function actorFrom(body: Body): string {
  const raw = typeof body.actor === "string" ? stripControl(body.actor).trim() : "";
  return raw ? `Admin: ${raw.slice(0, 60)}` : "Admin";
}

const dbError = (where: string, message: string) => {
  console.error(`business-admin ${where}:`, message);
  return errorJson("Database request failed. Please try again.", 500);
};

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function catalog(): Promise<Response> {
  const [products, variations, categories, sellers] = await Promise.all([
    admin.from("products").select("id,name,category,image_url,stock_quantity,base_price,available").order("name"),
    admin.from("product_variations").select("id,product_id,name,price,stock_quantity").order("quantity_mg"),
    admin.from("categories").select("id,name,sort_order").order("sort_order"),
    admin.from("sellers").select("id,name,code,active").order("name"),
  ]);
  const failed = [products, variations, categories, sellers].find((r) => r.error);
  if (failed?.error) return dbError("catalog", failed.error.message);
  return json({
    products: products.data,
    variations: variations.data,
    categories: categories.data,
    sellers: sellers.data,
    generated_at: new Date().toISOString(),
  });
}

/**
 * Orders, oldest first, offset-paged. Ascending order keeps offsets stable while new orders arrive
 * (they are appended at the end), so paging through never skips or repeats an order.
 * `columns: "full"` returns every column (the existing Orders / Inventory screens need tracking fields).
 */
export async function ordersPage(body: Body): Promise<Response> {
  const offset = Math.max(0, intOr(body.offset, 0));
  const limit = Math.min(ORDERS_PAGE_MAX, Math.max(1, intOr(body.limit, ORDERS_PAGE_MAX)));
  const { data, error } = await admin
    .from("orders")
    .select(body.columns === "full" ? "*" : ORDER_COLUMNS)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) return dbError("orders.page", error.message);
  const rows = data ?? [];
  return json({ orders: rows, next_offset: rows.length === limit ? offset + limit : null });
}

export async function inventoryLog(body: Body): Promise<Response> {
  const limit = Math.min(LOG_PAGE_MAX, Math.max(1, intOr(body.limit, 100)));
  const offset = Math.max(0, intOr(body.offset, 0));
  let q = admin
    .from("inventory_adjustments")
    .select(
      "id,batch_id,product_id,variation_id,product_name,variation_name,mode,previous_quantity,new_quantity,delta,actor,created_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (isUuid(body.product_id)) q = q.eq("product_id", body.product_id);
  const { data, error, count } = await q;
  if (error) return dbError("inventory.log", error.message);
  return json({ entries: data ?? [], total: count ?? 0 });
}

// ---------------------------------------------------------------------------
// Sellers
// ---------------------------------------------------------------------------

export async function saveSeller(body: Body): Promise<Response> {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 1 || name.length > 80) return errorJson("Seller name must be 1-80 characters");
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (code && !SELLER_CODE_RE.test(code)) return errorJson("Seller code must be 2-20 letters, numbers, - or _");
  const row = { name, code: code || null, active: body.active !== false, updated_at: new Date().toISOString() };
  const res = isUuid(body.id)
    ? await admin.from("sellers").update(row).eq("id", body.id).select("id,name,code,active").maybeSingle()
    : await admin.from("sellers").insert(row).select("id,name,code,active").single();
  if (res.error) {
    if (res.error.code === "23505") return errorJson("That seller code is already used");
    return dbError("sellers.save", res.error.message);
  }
  if (!res.data) return errorJson("Seller not found", 404);
  return json({ seller: res.data });
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export async function assignSeller(body: Body): Promise<Response> {
  const ids = Array.isArray(body.order_ids) ? body.order_ids.filter(isUuid) : [];
  if (ids.length === 0) return errorJson("Select at least one order");
  if (ids.length > ASSIGN_MAX) return errorJson(`At most ${ASSIGN_MAX} orders at a time`);
  const sellerId = body.seller_id === null ? null : isUuid(body.seller_id) ? body.seller_id : undefined;
  if (sellerId === undefined) return errorJson("Invalid seller");
  if (sellerId) {
    const { data: seller } = await admin.from("sellers").select("id").eq("id", sellerId).maybeSingle();
    if (!seller) return errorJson("Seller not found", 404);
  }
  const { data, error } = await admin.from("orders").update({ seller_id: sellerId }).in("id", ids).select("id");
  if (error) return dbError("orders.assign_seller", error.message);
  return json({ updated: data?.length ?? 0 });
}

const TRANSITION_MESSAGES: Record<string, string> = {
  not_found: "Order not found",
  already: "This order was already processed",
  insufficient_stock: "Not enough stock to confirm this order",
};

interface TransitionResult {
  status?: string;
  item?: string;
  have?: number;
  need?: number;
  current?: string;
}

function transitionError(r: TransitionResult): string {
  const base = TRANSITION_MESSAGES[r.status ?? ""] ?? "Order update failed";
  if (r.status === "insufficient_stock") return `${base}: ${r.item} (have ${r.have}, need ${r.need})`;
  return r.current ? `${base} (status: ${r.current})` : base;
}

/** Atomic confirm / cancel through the same row-locking RPCs the Telegram bot uses. */
export async function transitionOrder(body: Body, kind: "confirm" | "cancel", actor: string): Promise<Response> {
  if (!isUuid(body.order_id)) return errorJson("Invalid order");
  const fn = kind === "confirm" ? "tg_confirm_order" : "tg_cancel_order";
  const { data, error } = await admin.rpc(fn, { p_order_id: body.order_id, p_actor: actor });
  if (error) return dbError(`orders.${kind}`, error.message);
  const result = (data ?? {}) as TransitionResult;
  if (result.status === "ok") return json({ ok: true, result });
  return json({ ok: false, status: result.status, error: transitionError(result) }, 409);
}

/**
 * Order status change from the Orders screen. Stock-affecting transitions go through the atomic RPCs:
 * new -> confirmed deducts stock (tg_confirm_order); cancelling a new/confirmed/processing order
 * restocks when stock was held (tg_cancel_order). Other moves only change the status, and only if the
 * order is still in the status the admin saw (no lost updates).
 */
export async function setOrderStatus(body: Body, actor: string): Promise<Response> {
  if (!isUuid(body.order_id)) return errorJson("Invalid order");
  const next = body.order_status;
  if (typeof next !== "string" || !(ORDER_STATUSES as readonly string[]).includes(next)) {
    return errorJson("Invalid order status");
  }
  const { data: current, error } = await admin.from("orders").select("order_status").eq("id", body.order_id).maybeSingle();
  if (error) return dbError("orders.set_status", error.message);
  if (!current) return errorJson("Order not found", 404);
  const from = current.order_status as string;
  if (body.expected_status !== undefined && body.expected_status !== from) {
    return errorJson("The order changed meanwhile. Refresh and try again.", 409);
  }
  if (from === next) return json({ ok: true, unchanged: true });
  if (!canChangeOrderStatus(from, next)) return errorJson("Invalid order transition. Refresh and try again.", 409);
  if (next === "confirmed" && from === "new") return transitionOrder(body, "confirm", actor);
  if (next === "cancelled") return transitionOrder(body, "cancel", actor);
  const { data, error: updError } = await admin
    .from("orders")
    .update({ order_status: next, updated_at: new Date().toISOString() })
    .eq("id", body.order_id)
    .eq("order_status", from)
    .select("id")
    .maybeSingle();
  if (updError) return dbError("orders.set_status", updError.message);
  if (!data) return json({ ok: false, error: "The order changed meanwhile. Refresh and try again." }, 409);
  return json({ ok: true });
}

const cleanText = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = stripControl(v, " ").trim();
  return t ? t.slice(0, max) : null;
};

export async function saveTracking(body: Body): Promise<Response> {
  if (!isUuid(body.order_id)) return errorJson("Invalid order");
  const patch = {
    tracking_number: cleanText(body.tracking_number, TRACKING_MAX),
    shipping_provider: cleanText(body.shipping_provider, SHIPPING_PROVIDERS_MAX) ?? "jnt",
    shipping_note: cleanText(body.shipping_note, NOTE_MAX),
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await admin.from("orders").update(patch).eq("id", body.order_id).select("id").maybeSingle();
  if (error) return dbError("orders.save_tracking", error.message);
  if (!data) return errorJson("Order not found", 404);
  return json({ ok: true, order: { id: data.id, ...patch } });
}

export async function setPaymentStatus(body: Body): Promise<Response> {
  if (!isUuid(body.order_id)) return errorJson("Invalid order");
  const status = body.payment_status;
  if (typeof status !== "string" || !(PAYMENT_STATUSES as readonly string[]).includes(status)) {
    return errorJson("Invalid payment status");
  }
  const { data, error } = await admin
    .from("orders")
    .update({ payment_status: status, updated_at: new Date().toISOString() })
    .eq("id", body.order_id)
    .select("id,payment_status")
    .maybeSingle();
  if (error) return dbError("orders.set_payment_status", error.message);
  if (!data) return errorJson("Order not found", 404);
  return json({ order: data });
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export async function bulkUpdateStock(body: Body, actor: string): Promise<Response> {
  if (!Array.isArray(body.changes) || body.changes.length === 0) return errorJson("Nothing to save");
  const batchId = body.batch_id === undefined || body.batch_id === null ? null : String(body.batch_id);
  if (batchId !== null && !isUuid(batchId)) return errorJson("Invalid batch id");
  const { data, error } = await admin.rpc("bsuite_bulk_update_stock", {
    p_changes: body.changes,
    p_actor: actor,
    p_batch_id: batchId,
  });
  if (error) return dbError("inventory.bulk_update", error.message);
  const result = (data ?? {}) as { status?: string; message?: string };
  if (result.status === "ok") return json(result);
  if (result.status === "invalid") return errorJson(result.message ?? "Invalid changes");
  return json(result, 409);
}
