// Business Suite — shared sales core.
//
// Imported by BOTH the admin dashboard (Vite/browser) and the `business-admin` edge function (Deno),
// so the dashboard, the Excel export and the Google Sheets sync all apply the SAME rules.
// Keep this file dependency-free and free of Deno/DOM APIs.
//
// Money model (mirrors Checkout.tsx):
//   orders.total_price      = item subtotal - discount        (shipping NOT included)
//   orders.discount_applied = promo discount
//   orders.shipping_fee     = shipping
//   order_items[].price     = unit price AT THE TIME OF ORDER (historical), .total = price * quantity
// Derived:
//   subtotal = total_price + discount_applied
//   total    = total_price + shipping_fee          (what the customer paid)
//
// Timezone: all business reporting uses Asia/Manila (UTC+8, no daylight saving).

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SalesOrderItem {
  /** Stable order-item id: `${orderId}:${index}` (order_items is a JSONB array without its own ids). */
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  variationId: string | null;
  variationName: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface SalesOrder {
  id: string;
  orderNumber: string | null;
  createdAt: string; // ISO (UTC)
  updatedAt: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  shippingLocation: string | null;
  items: SalesOrderItem[];
  subtotal: number;
  discount: number;
  shippingFee: number;
  total: number;
  paymentMethod: string | null;
  paymentStatus: string;
  orderStatus: string;
  sellerId: string | null;
  promoCode: string | null;
}

export const ORDER_STATUSES = ['new', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'] as const;

// Only confirmation deducts inventory. Cancellation can return it only before shipment.
export function canChangeOrderStatus(from: string, to: string): boolean {
  switch (from) {
    case 'new': return to === 'confirmed' || to === 'cancelled';
    case 'confirmed': return ['processing', 'shipped', 'delivered', 'cancelled'].includes(to);
    case 'processing': return ['confirmed', 'shipped', 'delivered', 'cancelled'].includes(to);
    case 'shipped': return to === 'delivered';
    default: return false;
  }
}
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded'] as const;

// ---------------------------------------------------------------------------
// Coercion
// ---------------------------------------------------------------------------

export const toNum = (x: unknown): number => {
  const n = typeof x === 'number' ? x : Number(x);
  return Number.isFinite(n) ? n : 0;
};

const toStr = (x: unknown): string => (typeof x === 'string' ? x : x === null || x === undefined ? '' : String(x));
const toStrOrNull = (x: unknown): string | null => {
  const s = toStr(x).trim();
  return s ? s : null;
};

/** Round to centavos to keep float noise out of totals. */
export const money = (n: number): number => Math.round(toNum(n) * 100) / 100;

export function composeAddress(row: Record<string, unknown>): string {
  return [
    row.shipping_address,
    row.shipping_barangay,
    row.shipping_city,
    row.shipping_state,
    row.shipping_zip_code,
    row.shipping_country,
  ]
    .map((p) => toStr(p).trim())
    .filter(Boolean)
    .join(', ');
}

/** Normalizes a raw `orders` row (as returned by PostgREST) into a SalesOrder. Never throws. */
export function normalizeOrder(raw: unknown): SalesOrder {
  const row = (raw ?? {}) as Record<string, unknown>;
  const id = toStr(row.id);
  const rawItems = Array.isArray(row.order_items) ? row.order_items : [];
  const items: SalesOrderItem[] = rawItems.map((r, index) => {
    const it = (r ?? {}) as Record<string, unknown>;
    const quantity = toNum(it.quantity);
    const unitPrice = toNum(it.price);
    const storedTotal = it.total === undefined || it.total === null ? null : toNum(it.total);
    return {
      id: `${id}:${index}`,
      orderId: id,
      productId: toStr(it.product_id),
      productName: toStr(it.product_name) || 'Unknown product',
      variationId: toStrOrNull(it.variation_id),
      variationName: toStrOrNull(it.variation_name),
      quantity,
      unitPrice,
      lineTotal: money(storedTotal ?? unitPrice * quantity),
    };
  });
  const net = toNum(row.total_price);
  const discount = toNum(row.discount_applied);
  const shippingFee = toNum(row.shipping_fee);
  return {
    id,
    orderNumber: toStrOrNull(row.order_number),
    createdAt: toStr(row.created_at),
    updatedAt: toStrOrNull(row.updated_at),
    customerName: toStr(row.customer_name),
    customerEmail: toStr(row.customer_email),
    customerPhone: toStr(row.customer_phone),
    address: composeAddress(row),
    shippingLocation: toStrOrNull(row.shipping_location),
    items,
    subtotal: money(net + discount),
    discount: money(discount),
    shippingFee: money(shippingFee),
    total: money(net + shippingFee),
    paymentMethod: toStrOrNull(row.payment_method_name),
    paymentStatus: toStr(row.payment_status) || 'pending',
    orderStatus: toStr(row.order_status) || 'new',
    sellerId: toStrOrNull(row.seller_id),
    promoCode: toStrOrNull(row.promo_code),
  };
}

/** Columns the business suite needs from `orders` (used by the edge function select). */
export const ORDER_COLUMNS = [
  'id',
  'order_number',
  'created_at',
  'updated_at',
  'customer_name',
  'customer_email',
  'customer_phone',
  'shipping_address',
  'shipping_barangay',
  'shipping_city',
  'shipping_state',
  'shipping_zip_code',
  'shipping_country',
  'shipping_location',
  'order_items',
  'total_price',
  'discount_applied',
  'shipping_fee',
  'payment_method_name',
  'payment_status',
  'order_status',
  'promo_code',
  'seller_id',
].join(',');

// ---------------------------------------------------------------------------
// Revenue recognition
// ---------------------------------------------------------------------------

/**
 * An order is VOID (excluded from every sales figure) when it was cancelled or refunded.
 * Everything else counts as a sale, matching the existing dashboard (new/unpaid orders count;
 * use the payment-status filter to look at paid orders only).
 */
/**
 * Orders that are not sales: cancelled, refunded, or whose payment failed. They stay visible in records,
 * exports and the Google Sheet (labelled), but never count toward revenue or quantities.
 */
export function isVoided(order: Pick<SalesOrder, 'orderStatus' | 'paymentStatus'>): boolean {
  return salesStatusLabel(order) !== 'Counted';
}

export function salesStatusLabel(order: Pick<SalesOrder, 'orderStatus' | 'paymentStatus'>): string {
  if (order.paymentStatus.toLowerCase() === 'refunded' || order.orderStatus.toLowerCase() === 'refunded') {
    return 'Refunded';
  }
  if (order.orderStatus.toLowerCase() === 'cancelled') return 'Cancelled';
  if (order.paymentStatus.toLowerCase() === 'failed') return 'Payment failed';
  return 'Counted';
}

// ---------------------------------------------------------------------------
// Asia/Manila time (UTC+8, no DST)
// ---------------------------------------------------------------------------

export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface ManilaParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number;
  weekday: number; // 0=Sun..6=Sat
}

export function manilaParts(input: Date | string | number): ManilaParts | null {
  const ms = input instanceof Date ? input.getTime() : new Date(input).getTime();
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + MANILA_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' of the Manila calendar day containing the instant. */
export function manilaDayKey(input: Date | string | number): string {
  const p = manilaParts(input);
  return p ? `${p.year}-${pad2(p.month)}-${pad2(p.day)}` : '';
}

/** 'YYYY-MM-DD HH:mm' in Manila time. */
export function formatManilaDateTime(input: Date | string | number): string {
  const p = manilaParts(input);
  return p ? `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}` : '';
}

/** UTC instant of Manila midnight for the given calendar date (month is 1-based; overflow is normalized). */
export function manilaMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day) - MANILA_OFFSET_MS);
}

/** Parses 'YYYY-MM-DD' as Manila midnight. Returns null for malformed input. */
export function parseManilaDay(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = manilaMidnight(y, mo, d);
  return manilaDayKey(date) === key ? date : null; // rejects 2026-02-31
}

// ---------------------------------------------------------------------------
// Spreadsheet safety (Excel export + Google Sheets)
// ---------------------------------------------------------------------------

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PHONE_LIKE = /^\+?[\d\s().-]{4,}$/;

/**
 * Neutralizes spreadsheet formula injection in customer-entered text (OWASP CSV injection guidance):
 * a value starting with = + - @ TAB or CR gets a leading apostrophe. Phone numbers such as
 * "+63 917 123 4567" are left intact (they cannot form a formula).
 */
export function sanitizeCell(value: string): string {
  const s = toStr(value);
  if (!FORMULA_PREFIX.test(s)) return s;
  if (PHONE_LIKE.test(s)) return s;
  return `'${s}`;
}

// ---------------------------------------------------------------------------
// Row builders (shared by Excel "Orders"/"Order Items" sheets and Google Sheets sync)
// ---------------------------------------------------------------------------

export type CellValue = string | number;

export const ORDER_SHEET_HEADERS = [
  'Order ID',
  'Order Number',
  'Order Date (Manila)',
  'Customer Name',
  'Complete Address',
  'Contact Number',
  'Email',
  'Products Ordered',
  'Total Quantity',
  'Subtotal',
  'Discount',
  'Shipping Fee',
  'Total Amount',
  'Payment Option',
  'Payment Status',
  'Order Status',
  'Sales Status',
  'Seller',
  'Promo Code',
  'Last Updated (Manila)',
] as const;

export const ORDER_ITEM_SHEET_HEADERS = [
  'Order Item ID',
  'Order ID',
  'Order Number',
  'Order Date (Manila)',
  'Customer Name',
  'Product',
  'Variant / Strength',
  'Quantity',
  'Unit Price',
  'Line Subtotal',
  'Payment Status',
  'Order Status',
  'Sales Status',
  'Seller',
] as const;

export function itemLabel(item: Pick<SalesOrderItem, 'productName' | 'variationName'>): string {
  return item.variationName ? `${item.productName} — ${item.variationName}` : item.productName;
}

export function orderUnits(order: Pick<SalesOrder, 'items'>): number {
  return order.items.reduce((s, it) => s + it.quantity, 0);
}

export function orderSheetRow(order: SalesOrder, sellerName: string | null): CellValue[] {
  const products = order.items.map((it) => `${itemLabel(it)} x${it.quantity}`).join('; ');
  return [
    order.id,
    sanitizeCell(order.orderNumber ?? ''),
    formatManilaDateTime(order.createdAt),
    sanitizeCell(order.customerName),
    sanitizeCell(order.address),
    sanitizeCell(order.customerPhone),
    sanitizeCell(order.customerEmail),
    sanitizeCell(products),
    orderUnits(order),
    order.subtotal,
    order.discount,
    order.shippingFee,
    order.total,
    sanitizeCell(order.paymentMethod ?? ''),
    sanitizeCell(order.paymentStatus),
    sanitizeCell(order.orderStatus),
    salesStatusLabel(order),
    sanitizeCell(sellerName ?? 'Unattributed'),
    sanitizeCell(order.promoCode ?? ''),
    order.updatedAt ? formatManilaDateTime(order.updatedAt) : '',
  ];
}

export function orderItemSheetRows(order: SalesOrder, sellerName: string | null): CellValue[][] {
  return order.items.map((it) => [
    it.id,
    order.id,
    sanitizeCell(order.orderNumber ?? ''),
    formatManilaDateTime(order.createdAt),
    sanitizeCell(order.customerName),
    sanitizeCell(it.productName),
    sanitizeCell(it.variationName ?? ''),
    it.quantity,
    it.unitPrice,
    it.lineTotal,
    sanitizeCell(order.paymentStatus),
    sanitizeCell(order.orderStatus),
    salesStatusLabel(order),
    sanitizeCell(sellerName ?? 'Unattributed'),
  ]);
}

// ---------------------------------------------------------------------------
// Summaries (Google Sheets "Daily Sales Summary" / "Product Sales Summary", Excel "Sales Summary")
// ---------------------------------------------------------------------------

export const DAILY_SUMMARY_HEADERS = [
  'Date (Manila)',
  'Orders',
  'Units Sold',
  'Subtotal',
  'Discounts',
  'Shipping',
  'Revenue',
  'Average Order Value',
  'Excluded Orders (Cancelled / Refunded / Payment Failed)',
] as const;

export interface DailySummaryRow {
  day: string;
  orders: number;
  units: number;
  subtotal: number;
  discounts: number;
  shipping: number;
  revenue: number;
  avgOrderValue: number;
  voided: number;
}

export function dailySummary(orders: SalesOrder[]): DailySummaryRow[] {
  const map = new Map<string, DailySummaryRow>();
  for (const o of orders) {
    const day = manilaDayKey(o.createdAt);
    if (!day) continue;
    let row = map.get(day);
    if (!row) {
      row = { day, orders: 0, units: 0, subtotal: 0, discounts: 0, shipping: 0, revenue: 0, avgOrderValue: 0, voided: 0 };
      map.set(day, row);
    }
    if (isVoided(o)) {
      row.voided += 1;
      continue;
    }
    row.orders += 1;
    row.units += orderUnits(o);
    row.subtotal += o.subtotal;
    row.discounts += o.discount;
    row.shipping += o.shippingFee;
    row.revenue += o.total;
  }
  return [...map.values()]
    .map((r) => ({
      ...r,
      subtotal: money(r.subtotal),
      discounts: money(r.discounts),
      shipping: money(r.shipping),
      revenue: money(r.revenue),
      avgOrderValue: r.orders ? money(r.revenue / r.orders) : 0,
    }))
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)); // newest first
}

export const PRODUCT_SUMMARY_HEADERS = [
  'Product',
  'Variant / Strength',
  'Units Sold',
  'Revenue',
  '% of Product Revenue',
  'Orders',
  'Last Sold (Manila)',
] as const;

export interface ProductSummaryRow {
  key: string;
  productName: string;
  variationName: string;
  units: number;
  revenue: number;
  share: number;
  orders: number;
  lastSold: string;
}

export const skuKey = (productId: string, variationId: string | null): string => `${productId}::${variationId ?? ''}`;

export function productSummary(orders: SalesOrder[]): ProductSummaryRow[] {
  const map = new Map<string, ProductSummaryRow & { orderIds: Set<string>; lastMs: number }>();
  let total = 0;
  for (const o of orders) {
    if (isVoided(o)) continue;
    const createdMs = new Date(o.createdAt).getTime();
    for (const it of o.items) {
      const key = skuKey(it.productId || it.productName, it.variationId ?? it.variationName);
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          productName: it.productName,
          variationName: it.variationName ?? '',
          units: 0,
          revenue: 0,
          share: 0,
          orders: 0,
          lastSold: '',
          orderIds: new Set(),
          lastMs: -Infinity,
        };
        map.set(key, row);
      }
      row.units += it.quantity;
      row.revenue += it.lineTotal;
      row.orderIds.add(o.id);
      if (Number.isFinite(createdMs) && createdMs > row.lastMs) row.lastMs = createdMs;
      total += it.lineTotal;
    }
  }
  return [...map.values()]
    .map(({ orderIds, lastMs, ...r }) => ({
      ...r,
      revenue: money(r.revenue),
      share: total ? r.revenue / total : 0,
      orders: orderIds.size,
      lastSold: Number.isFinite(lastMs) ? formatManilaDateTime(lastMs) : '',
    }))
    .sort((a, b) => b.revenue - a.revenue);
}
