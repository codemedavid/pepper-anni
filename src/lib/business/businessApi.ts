// Typed client for the `business-admin` edge function. Every call carries the admin session token;
// customer data never travels through the public anon API.
import { clearBusinessCache } from './dataCache';
import { callEdge, EdgeError } from '../edgeApi';
import { getAdminToken } from '../adminSession';
import { normalizeOrder, toNum, type SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import type { CatalogProduct, Category, Seller } from './salesAnalytics';
import type { StockChange } from './stockEdits';

const FN = 'business-admin';
const ACTOR_KEY = 'pa_admin_actor';
const ORDERS_PAGE = 1000;
const MAX_ORDER_PAGES = 200; // 200k orders safety cap

// ---------------------------------------------------------------------------
// "Who is doing this" (the admin password is shared, so the person types their name once)
// ---------------------------------------------------------------------------

export function getActorName(): string {
  try {
    return localStorage.getItem(ACTOR_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setActorName(name: string): void {
  try {
    localStorage.setItem(ACTOR_KEY, name.trim().slice(0, 60));
  } catch {
    /* storage unavailable */
  }
}

function call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  return callEdge<T>(FN, { action, actor: getActorName(), ...params }, { token: getAdminToken() });
}

// ---------------------------------------------------------------------------
// Catalog + orders
// ---------------------------------------------------------------------------

export interface SuiteFlags {
  enabled: boolean;
  sheets_enabled: boolean;
}

export const pingSuite = (): Promise<SuiteFlags> => call<SuiteFlags>('ping');

export interface RawCatalog {
  products: Record<string, unknown>[];
  variations: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  sellers: Record<string, unknown>[];
}

export interface CatalogData {
  products: CatalogProduct[];
  categories: Category[];
  sellers: Seller[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const int = (v: unknown): number => Math.trunc(toNum(v));

export function mapCatalog(raw: RawCatalog): CatalogData {
  const variationsByProduct = new Map<string, CatalogProduct['variations']>();
  for (const v of raw.variations ?? []) {
    const productId = str(v.product_id);
    const list = variationsByProduct.get(productId) ?? [];
    variationsByProduct.set(productId, [
      ...list,
      { id: str(v.id), productId, name: str(v.name), price: toNum(v.price), stock: int(v.stock_quantity) },
    ]);
  }
  return {
    products: (raw.products ?? []).map((p) => ({
      id: str(p.id),
      name: str(p.name),
      categoryId: str(p.category),
      imageUrl: typeof p.image_url === 'string' && p.image_url ? p.image_url : null,
      stock: int(p.stock_quantity),
      basePrice: toNum(p.base_price),
      available: p.available !== false,
      variations: variationsByProduct.get(str(p.id)) ?? [],
    })),
    categories: (raw.categories ?? []).map((c) => ({ id: str(c.id), name: str(c.name) })),
    sellers: (raw.sellers ?? []).map((s) => ({
      id: str(s.id),
      name: str(s.name),
      code: typeof s.code === 'string' ? s.code : null,
      active: s.active !== false,
    })),
  };
}

export async function fetchCatalog(): Promise<CatalogData> {
  return mapCatalog(await call<RawCatalog>('catalog'));
}

async function fetchOrderPages(columns?: 'full'): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  let offset: number | null = 0;
  for (let page = 0; offset !== null && page < MAX_ORDER_PAGES; page += 1) {
    const res: { orders: Record<string, unknown>[]; next_offset: number | null } = await call('orders.page', {
      offset,
      limit: ORDERS_PAGE,
      ...(columns ? { columns } : {}),
    });
    out.push(...res.orders);
    offset = res.next_offset;
  }
  return out;
}

/** Loads every order (paged, oldest first) and normalizes it. */
export async function fetchAllOrders(): Promise<SalesOrder[]> {
  return (await fetchOrderPages()).map(normalizeOrder);
}

/**
 * Every order with all columns, oldest first, through the admin-only edge function. Used by the
 * existing Orders, Inventory and Sales Analytics screens so browsers never read `orders` directly.
 */
export const fetchFullOrderRows = (): Promise<Record<string, unknown>[]> => fetchOrderPages('full');

// ---------------------------------------------------------------------------
// Order actions
// ---------------------------------------------------------------------------

async function mutate<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const result = await call<T>(action, params);
  clearBusinessCache();
  return result;
}

export const assignSeller = (orderIds: string[], sellerId: string | null) =>
  mutate<{ updated: number }>('orders.assign_seller', { order_ids: orderIds, seller_id: sellerId });

export const confirmOrder = (orderId: string) => mutate<{ ok: boolean }>('orders.confirm', { order_id: orderId });
export const cancelOrder = (orderId: string) => mutate<{ ok: boolean }>('orders.cancel', { order_id: orderId });
export const setPaymentStatus = (orderId: string, paymentStatus: string) =>
  mutate<{ order: { id: string; payment_status: string } }>('orders.set_payment_status', {
    order_id: orderId,
    payment_status: paymentStatus,
  });

/** Status change with stock handled atomically on the server (confirm deducts, cancel restocks). */
export const setOrderStatus = (orderId: string, orderStatus: string, expectedStatus: string) =>
  mutate<{ ok: boolean }>('orders.set_status', { order_id: orderId, order_status: orderStatus, expected_status: expectedStatus });

export const saveTracking = (orderId: string, tracking: { trackingNumber: string; shippingProvider: string; shippingNote: string }) =>
  mutate<{ ok: boolean }>('orders.save_tracking', {
    order_id: orderId,
    tracking_number: tracking.trackingNumber,
    shipping_provider: tracking.shippingProvider,
    shipping_note: tracking.shippingNote,
  });

export const saveSeller = (seller: { id?: string; name: string; code?: string; active?: boolean }) =>
  mutate<{ seller: Seller }>('sellers.save', seller);

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export interface BulkConflict {
  key: string;
  product_id: string;
  variation_id: string | null;
  expected: string | number | null;
  current: number;
}

export interface BulkResult {
  status: 'ok' | 'rejected';
  batch_id?: string;
  applied?: { key: string; previous: number; new: number }[];
  errors?: { key: string; error: string }[];
  conflicts?: BulkConflict[];
}

/** Server keys are `${productId}:${variationId}`; the client uses skuKey (`::`). */
export const serverKeyToSkuKey = (key: string): string => {
  const [productId, variationId] = key.split(':');
  return `${productId}::${variationId ?? ''}`;
};

/**
 * Saves all stock edits in one all-or-nothing transaction. Conflicts are returned, not thrown.
 * `batchId` makes the save idempotent: re-sending the same id after a lost response never applies twice.
 */
export async function bulkUpdateStock(changes: StockChange[], batchId: string): Promise<BulkResult> {
  const payload = changes.map((c) => ({
    product_id: c.productId,
    variation_id: c.variationId,
    mode: c.mode,
    value: c.value,
    expected: c.expected,
  }));
  try {
    return await mutate<BulkResult>('inventory.bulk_update', { changes: payload, batch_id: batchId });
  } catch (e) {
    if (e instanceof EdgeError && e.status === 409 && e.data && typeof e.data === 'object') {
      const body = e.data as BulkResult;
      return { status: 'rejected', errors: body.errors ?? [], conflicts: body.conflicts ?? [] };
    }
    throw e;
  }
}

export interface AdjustmentEntry {
  id: number;
  batch_id: string;
  product_id: string;
  variation_id: string | null;
  product_name: string | null;
  variation_name: string | null;
  mode: 'set' | 'add';
  previous_quantity: number;
  new_quantity: number;
  delta: number;
  actor: string;
  created_at: string;
}

export const fetchInventoryLog = (offset = 0, limit = 50) =>
  call<{ entries: AdjustmentEntry[]; total: number }>('inventory.log', { offset, limit });

// ---------------------------------------------------------------------------
// Google Sheets
// ---------------------------------------------------------------------------

export interface SheetsStatus {
  enabled: boolean;
  spreadsheet_id: string | null;
  spreadsheet_url: string | null;
  credentials_configured: boolean;
  service_account_email: string | null;
  last_success_at: string | null;
  last_attempt_at: string | null;
  last_error: string | null;
  pending: number;
  failing: number;
}

export interface SheetsLog {
  id: number;
  created_at: string;
  level: 'info' | 'error';
  message: string;
  orders_synced: number;
}

export interface SheetsFailing {
  order_id: string;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string;
}

export interface SyncResult {
  status: 'ok' | 'skipped' | 'busy' | 'error';
  synced?: number;
  message?: string;
}

export const sheetsStatus = () => call<SheetsStatus>('sheets.status');
export const sheetsSave = (patch: { spreadsheet?: string; enabled?: boolean }) => call<SheetsStatus>('sheets.save', patch);
export const sheetsTest = () => call<{ ok: boolean; title?: string; error?: string }>('sheets.test');
export const sheetsEnqueueAll = () => call<{ queued: number }>('sheets.enqueue_all');
export const sheetsSyncNow = () => call<SyncResult>('sheets.sync_now');
export const sheetsLogs = () => call<{ logs: SheetsLog[]; failing: SheetsFailing[] }>('sheets.logs');

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong');
