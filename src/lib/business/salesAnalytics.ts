// Business Suite analytics: pure functions over normalized orders + catalog.
//
// Rules (see salesCore.ts for the money model):
//  - Cancelled / refunded orders are VOID: excluded from every sales figure, reported separately.
//  - Order-level figures (revenue, discounts, shipping, order count) are counted ONCE per order, even when
//    the order has several products. Item-level figures (units, product revenue) are summed per line.
//  - Line revenue uses the historical unit price stored on the order, never the current catalog price.
//  - When a product / variant / category filter is active, an order is "scoped": its revenue is the sum of
//    the matching lines and its discount is allocated pro-rata to those lines.
import {
  isVoided,
  manilaDayKey,
  manilaParts,
  money,
  skuKey,
  type SalesOrder,
  type SalesOrderItem,
} from '../../../supabase/functions/_shared/salesCore';
import {
  WEEKDAYS,
  MONTHS,
  buildBuckets,
  bucketKey,
  inRange,
  rangeDays,
  type DateRange,
  type Granularity,
} from './dateRanges';

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export interface CatalogVariation {
  id: string;
  productId: string;
  name: string;
  price: number;
  stock: number;
}

export interface CatalogProduct {
  id: string;
  name: string;
  categoryId: string;
  imageUrl: string | null;
  stock: number;
  basePrice: number;
  available: boolean;
  variations: CatalogVariation[];
}

export interface Category {
  id: string;
  name: string;
}

export interface Seller {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
}

/** One sellable unit: a variation, or a product that has no variations. */
export interface Sku {
  key: string;
  productId: string;
  variationId: string | null;
  productName: string;
  variationName: string | null;
  categoryId: string;
  categoryName: string;
  imageUrl: string | null;
  stock: number;
  price: number;
  /** True when the SKU only exists in past orders (product/variation deleted since). */
  archived: boolean;
}

export const UNCATEGORIZED = 'Uncategorized';
export const UNATTRIBUTED_ID = '__unattributed__';
export const UNATTRIBUTED_LABEL = 'Unattributed';

export function buildSkus(products: CatalogProduct[], categories: Category[]): Sku[] {
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const out: Sku[] = [];
  for (const p of products) {
    const categoryName = catName.get(p.categoryId) ?? UNCATEGORIZED;
    if (p.variations.length === 0) {
      out.push({
        key: skuKey(p.id, null),
        productId: p.id,
        variationId: null,
        productName: p.name,
        variationName: null,
        categoryId: p.categoryId,
        categoryName,
        imageUrl: p.imageUrl,
        stock: p.stock,
        price: p.basePrice,
        archived: false,
      });
      continue;
    }
    for (const v of p.variations) {
      out.push({
        key: skuKey(p.id, v.id),
        productId: p.id,
        variationId: v.id,
        productName: p.name,
        variationName: v.name,
        categoryId: p.categoryId,
        categoryName,
        imageUrl: p.imageUrl,
        stock: v.stock,
        price: v.price,
        archived: false,
      });
    }
  }
  return out;
}

export interface SkuIndex {
  byKey: Map<string, Sku>;
  /** productId -> variation name (lower-case) -> sku key, for legacy lines without variation_id. */
  byVariationName: Map<string, Map<string, string>>;
  productCategory: Map<string, string>;
}

export function indexSkus(skus: Sku[]): SkuIndex {
  const byKey = new Map<string, Sku>();
  const byVariationName = new Map<string, Map<string, string>>();
  const productCategory = new Map<string, string>();
  for (const s of skus) {
    byKey.set(s.key, s);
    productCategory.set(s.productId, s.categoryId);
    if (s.variationName) {
      const m = byVariationName.get(s.productId) ?? new Map<string, string>();
      m.set(s.variationName.trim().toLowerCase(), s.key);
      byVariationName.set(s.productId, m);
    }
  }
  return { byKey, byVariationName, productCategory };
}

/** Maps an order line to its SKU key (falls back to name matching for legacy lines). */
export function itemSkuKey(item: SalesOrderItem, index: SkuIndex): string {
  if (item.variationId) return skuKey(item.productId, item.variationId);
  if (item.variationName) {
    const k = index.byVariationName.get(item.productId)?.get(item.variationName.trim().toLowerCase());
    if (k) return k;
    return skuKey(item.productId || item.productName, `name:${item.variationName}`);
  }
  return skuKey(item.productId || item.productName, null);
}

// ---------------------------------------------------------------------------
// Filters (Module 10)
// ---------------------------------------------------------------------------

export interface SalesFilters {
  productId: string;
  skuKey: string;
  categoryId: string;
  sellerId: string; // seller id, UNATTRIBUTED_ID, or ''
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  customer: string;
  orderQuery: string;
}

export const EMPTY_FILTERS: SalesFilters = {
  productId: '',
  skuKey: '',
  categoryId: '',
  sellerId: '',
  paymentMethod: '',
  paymentStatus: '',
  orderStatus: '',
  customer: '',
  orderQuery: '',
};

export function activeFilterCount(f: SalesFilters): number {
  return Object.values(f).filter((v) => v !== '').length;
}

export interface ScopedOrder {
  order: SalesOrder;
  /** Lines that match the item filters (all lines when no item filter is active). */
  items: SalesOrderItem[];
  scoped: boolean;
  voided: boolean;
}

const hasItemFilter = (f: SalesFilters) => !!(f.productId || f.skuKey || f.categoryId);

/** Applies every non-date filter. Returns orders that still have at least one matching line. */
export function applyFilters(orders: SalesOrder[], f: SalesFilters, index: SkuIndex): ScopedOrder[] {
  const customer = f.customer.trim().toLowerCase();
  const query = f.orderQuery.trim().toLowerCase();
  const itemFilter = hasItemFilter(f);
  const out: ScopedOrder[] = [];
  for (const o of orders) {
    if (f.paymentMethod && (o.paymentMethod ?? '') !== f.paymentMethod) continue;
    if (f.paymentStatus && o.paymentStatus !== f.paymentStatus) continue;
    if (f.orderStatus && o.orderStatus !== f.orderStatus) continue;
    if (f.sellerId) {
      if (f.sellerId === UNATTRIBUTED_ID ? o.sellerId !== null : o.sellerId !== f.sellerId) continue;
    }
    if (customer) {
      const hay = `${o.customerName} ${o.customerEmail} ${o.customerPhone}`.toLowerCase();
      if (!hay.includes(customer)) continue;
    }
    if (query && !(o.id.toLowerCase().startsWith(query) || (o.orderNumber ?? '').toLowerCase().includes(query))) {
      continue;
    }
    let items = o.items;
    if (itemFilter) {
      items = o.items.filter((it) => {
        if (f.productId && it.productId !== f.productId) return false;
        if (f.skuKey && itemSkuKey(it, index) !== f.skuKey) return false;
        if (f.categoryId) {
          const cat = index.productCategory.get(it.productId) ?? '';
          if (cat !== f.categoryId) return false;
        }
        return true;
      });
      if (items.length === 0) continue;
    }
    out.push({ order: o, items, scoped: itemFilter, voided: isVoided(o) });
  }
  return out;
}

export function withinRange(scoped: ScopedOrder[], range: DateRange): ScopedOrder[] {
  return scoped.filter((s) => inRange(s.order.createdAt, range));
}

// ---------------------------------------------------------------------------
// Per-order measures
// ---------------------------------------------------------------------------

const lineSum = (items: SalesOrderItem[]) => items.reduce((s, it) => s + it.lineTotal, 0);

export function scopedUnits(s: ScopedOrder): number {
  return s.items.reduce((sum, it) => sum + it.quantity, 0);
}

export function scopedDiscount(s: ScopedOrder): number {
  if (!s.scoped) return s.order.discount;
  const sub = lineSum(s.order.items);
  return sub > 0 ? (s.order.discount * lineSum(s.items)) / sub : 0;
}

/**
 * Revenue for an order as seen through the active filters. Whole order: the amount collected (net of
 * discount, plus shipping). Item-filtered: the matching lines at the price paid (gross of the order
 * discount, no shipping), the same definition as the product table, Excel and Sheets product summaries.
 */
export function scopedRevenue(s: ScopedOrder): number {
  return s.scoped ? lineSum(s.items) : s.order.total;
}

// ---------------------------------------------------------------------------
// KPIs (Module 1) + comparisons (Module 4)
// ---------------------------------------------------------------------------

export interface Kpis {
  revenue: number;
  orders: number;
  units: number;
  avgOrderValue: number;
  discounts: number;
  shipping: number;
  voidedOrders: number;
  voidedValue: number;
}

export function computeKpis(scoped: ScopedOrder[]): Kpis {
  let revenue = 0;
  let orders = 0;
  let units = 0;
  let discounts = 0;
  let shipping = 0;
  let voidedOrders = 0;
  let voidedValue = 0;
  for (const s of scoped) {
    if (s.voided) {
      voidedOrders += 1;
      voidedValue += scopedRevenue(s);
      continue;
    }
    orders += 1;
    revenue += scopedRevenue(s);
    units += scopedUnits(s);
    discounts += scopedDiscount(s);
    if (!s.scoped) shipping += s.order.shippingFee;
  }
  return {
    revenue: money(revenue),
    orders,
    units,
    avgOrderValue: orders ? money(revenue / orders) : 0,
    discounts: money(discounts),
    shipping: money(shipping),
    voidedOrders,
    voidedValue: money(voidedValue),
  };
}

export type Trend = 'up' | 'down' | 'flat' | 'new' | 'none';

export interface MetricComparison {
  current: number;
  previous: number;
  diff: number;
  /** null when the previous period is zero: a percentage would be misleading. */
  pct: number | null;
  trend: Trend;
}

export function compareMetric(current: number, previous: number): MetricComparison {
  const c = Number.isFinite(current) ? current : 0;
  const p = Number.isFinite(previous) ? previous : 0;
  const diff = money(c - p);
  if (p === 0) {
    return { current: c, previous: p, diff, pct: null, trend: c === 0 ? 'none' : 'new' };
  }
  const pct = ((c - p) / Math.abs(p)) * 100;
  const trend: Trend = Math.abs(pct) < 0.05 ? 'flat' : pct > 0 ? 'up' : 'down';
  return { current: c, previous: p, diff, pct, trend };
}

export type KpiComparison = Record<'revenue' | 'orders' | 'units' | 'avgOrderValue' | 'discounts', MetricComparison>;

export function compareKpis(current: Kpis, previous: Kpis): KpiComparison {
  return {
    revenue: compareMetric(current.revenue, previous.revenue),
    orders: compareMetric(current.orders, previous.orders),
    units: compareMetric(current.units, previous.units),
    avgOrderValue: compareMetric(current.avgOrderValue, previous.avgOrderValue),
    discounts: compareMetric(current.discounts, previous.discounts),
  };
}

// ---------------------------------------------------------------------------
// Time series (Modules 1 + 9)
// ---------------------------------------------------------------------------

export interface SeriesPoint {
  key: string;
  label: string;
  revenue: number;
  orders: number;
  units: number;
}

export function salesSeries(scoped: ScopedOrder[], range: DateRange, g: Granularity): SeriesPoint[] {
  const buckets = buildBuckets(range, g);
  const points = buckets.map((b) => ({ key: b.key, label: b.label, revenue: 0, orders: 0, units: 0 }));
  const idx = new Map(points.map((p, i) => [p.key, i]));
  for (const s of scoped) {
    if (s.voided || !inRange(s.order.createdAt, range)) continue;
    const i = idx.get(bucketKey(s.order.createdAt, g));
    if (i === undefined) continue;
    points[i].revenue += scopedRevenue(s);
    points[i].orders += 1;
    points[i].units += scopedUnits(s);
  }
  return points.map((p) => ({ ...p, revenue: money(p.revenue) }));
}

// ---------------------------------------------------------------------------
// Breakdowns (payment method, seller)
// ---------------------------------------------------------------------------

export interface Segment {
  key: string;
  label: string;
  revenue: number;
  orders: number;
  units: number;
  share: number;
}

export function breakdown(
  scoped: ScopedOrder[],
  keyOf: (o: SalesOrder) => { key: string; label: string },
): Segment[] {
  const map = new Map<string, Segment>();
  let total = 0;
  for (const s of scoped) {
    if (s.voided) continue;
    const { key, label } = keyOf(s.order);
    const seg = map.get(key) ?? { key, label, revenue: 0, orders: 0, units: 0, share: 0 };
    const rev = scopedRevenue(s);
    seg.revenue += rev;
    seg.orders += 1;
    seg.units += scopedUnits(s);
    total += rev;
    map.set(key, seg);
  }
  return [...map.values()]
    .map((seg) => ({ ...seg, revenue: money(seg.revenue), share: total ? seg.revenue / total : 0 }))
    .sort((a, b) => b.revenue - a.revenue);
}

export const byPaymentMethod = (o: SalesOrder) => {
  const label = o.paymentMethod ?? 'Not specified';
  return { key: label, label };
};

export function bySeller(sellers: Seller[]) {
  const names = new Map(sellers.map((s) => [s.id, s.name]));
  return (o: SalesOrder) =>
    o.sellerId
      ? { key: o.sellerId, label: names.get(o.sellerId) ?? 'Removed seller' }
      : { key: UNATTRIBUTED_ID, label: UNATTRIBUTED_LABEL };
}

// ---------------------------------------------------------------------------
// Product sales (Module 5)
// ---------------------------------------------------------------------------

export interface ProductSalesRow {
  sku: Sku;
  units: number;
  revenue: number;
  orders: number;
  share: number;
  /** Units per ~30.44 days over the selected period; null when the period is shorter than 7 days. */
  avgMonthlyUnits: number | null;
}

const DAYS_PER_MONTH = 30.4375;
const MIN_DAYS_FOR_MONTHLY_AVG = 7;

/** Every catalog SKU (zero-sales included) plus archived SKUs that appear in the orders. */
export function productSalesTable(scopedInRange: ScopedOrder[], skus: Sku[], index: SkuIndex, range: DateRange): ProductSalesRow[] {
  const agg = new Map<string, { units: number; revenue: number; orders: Set<string> }>();
  const archived = new Map<string, Sku>();
  let total = 0;
  for (const s of scopedInRange) {
    if (s.voided) continue;
    for (const it of s.items) {
      const key = itemSkuKey(it, index);
      const a = agg.get(key) ?? { units: 0, revenue: 0, orders: new Set<string>() };
      a.units += it.quantity;
      a.revenue += it.lineTotal;
      a.orders.add(s.order.id);
      agg.set(key, a);
      total += it.lineTotal;
      if (!index.byKey.has(key) && !archived.has(key)) {
        archived.set(key, {
          key,
          productId: it.productId,
          variationId: it.variationId,
          productName: it.productName,
          variationName: it.variationName,
          categoryId: index.productCategory.get(it.productId) ?? '',
          categoryName: UNCATEGORIZED,
          imageUrl: null,
          stock: 0,
          price: it.unitPrice,
          archived: true,
        });
      }
    }
  }
  const days = rangeDays(range);
  const months = days / DAYS_PER_MONTH;
  return [...skus, ...archived.values()].map((sku) => {
    const a = agg.get(sku.key);
    const units = a?.units ?? 0;
    const revenue = money(a?.revenue ?? 0);
    return {
      sku,
      units,
      revenue,
      orders: a?.orders.size ?? 0,
      share: total ? (a?.revenue ?? 0) / total : 0,
      avgMonthlyUnits: days >= MIN_DAYS_FOR_MONTHLY_AVG ? Math.round((units / months) * 10) / 10 : null,
    };
  });
}

/** Units of one SKU per period (daily / weekly / monthly / yearly). */
export function skuUnitsSeries(
  scoped: ScopedOrder[],
  key: string,
  index: SkuIndex,
  range: DateRange,
  g: Granularity,
): SeriesPoint[] {
  const buckets = buildBuckets(range, g);
  const points = buckets.map((b) => ({ key: b.key, label: b.label, revenue: 0, orders: 0, units: 0 }));
  const idx = new Map(points.map((p, i) => [p.key, i]));
  for (const s of scoped) {
    if (s.voided || !inRange(s.order.createdAt, range)) continue;
    const lines = s.items.filter((it) => itemSkuKey(it, index) === key);
    if (lines.length === 0) continue;
    const i = idx.get(bucketKey(s.order.createdAt, g));
    if (i === undefined) continue;
    points[i].orders += 1;
    for (const it of lines) {
      points[i].units += it.quantity;
      points[i].revenue += it.lineTotal;
    }
  }
  return points.map((p) => ({ ...p, revenue: money(p.revenue) }));
}

// ---------------------------------------------------------------------------
// Rankings (Module 6)
// ---------------------------------------------------------------------------

export type RankMetric = 'units' | 'revenue';

export interface RankedRow extends ProductSalesRow {
  velocityPerDay: number;
  previousUnits: number;
  previousRevenue: number;
  change: MetricComparison;
}

export interface ProductRankings {
  top: RankedRow[];
  fastMoving: RankedRow[];
  slowMoving: RankedRow[];
  zeroSales: RankedRow[];
  increasing: RankedRow[];
  decreasing: RankedRow[];
}

export function productRankings(
  current: ProductSalesRow[],
  previous: ProductSalesRow[],
  metric: RankMetric,
  days: number,
  limit = 10,
): ProductRankings {
  const prev = new Map(previous.map((r) => [r.sku.key, r]));
  const rows: RankedRow[] = current.map((r) => {
    const p = prev.get(r.sku.key);
    const previousUnits = p?.units ?? 0;
    const previousRevenue = p?.revenue ?? 0;
    return {
      ...r,
      velocityPerDay: days > 0 ? r.units / days : 0,
      previousUnits,
      previousRevenue,
      change: metric === 'units' ? compareMetric(r.units, previousUnits) : compareMetric(r.revenue, previousRevenue),
    };
  });
  const value = (r: RankedRow) => (metric === 'units' ? r.units : r.revenue);
  const sold = rows.filter((r) => r.units > 0);
  const byVelocity = [...sold].sort((a, b) => b.velocityPerDay - a.velocityPerDay || value(b) - value(a));
  const fastCount = Math.min(limit, Math.ceil(byVelocity.length / 2));
  return {
    top: [...sold].sort((a, b) => value(b) - value(a)).slice(0, limit),
    fastMoving: byVelocity.slice(0, fastCount),
    slowMoving: byVelocity.slice(fastCount).reverse().slice(0, limit),
    zeroSales: rows.filter((r) => r.units === 0 && !r.sku.archived),
    increasing: rows
      .filter((r) => r.change.diff > 0)
      .sort((a, b) => b.change.diff - a.change.diff)
      .slice(0, limit),
    decreasing: rows
      .filter((r) => r.change.diff < 0)
      .sort((a, b) => a.change.diff - b.change.diff)
      .slice(0, limit),
  };
}

// ---------------------------------------------------------------------------
// Sellers (Module 7)
// ---------------------------------------------------------------------------

export interface SellerRow {
  key: string;
  name: string;
  active: boolean;
  orders: number;
  units: number;
  revenue: number;
  avgOrderValue: number;
  share: number;
  rank: number | null;
}

export function sellerPerformance(scopedInRange: ScopedOrder[], sellers: Seller[]): { sellers: SellerRow[]; unattributed: SellerRow } {
  const map = new Map<string, SellerRow>();
  const blank = (key: string, name: string, active: boolean): SellerRow => ({
    key,
    name,
    active,
    orders: 0,
    units: 0,
    revenue: 0,
    avgOrderValue: 0,
    share: 0,
    rank: null,
  });
  for (const s of sellers) map.set(s.id, blank(s.id, s.name, s.active));
  const unattributed = blank(UNATTRIBUTED_ID, UNATTRIBUTED_LABEL, true);
  let total = 0;
  for (const s of scopedInRange) {
    if (s.voided) continue;
    const id = s.order.sellerId;
    let row = id ? map.get(id) : unattributed;
    if (!row && id) {
      row = blank(id, 'Removed seller', false);
      map.set(id, row);
    }
    if (!row) continue;
    const rev = scopedRevenue(s);
    row.orders += 1;
    row.units += scopedUnits(s);
    row.revenue += rev;
    total += rev;
  }
  const finish = (r: SellerRow): SellerRow => ({
    ...r,
    revenue: money(r.revenue),
    avgOrderValue: r.orders ? money(r.revenue / r.orders) : 0,
    share: total ? r.revenue / total : 0,
  });
  const ranked = [...map.values()].map(finish).sort((a, b) => b.revenue - a.revenue || b.orders - a.orders);
  let rank = 0;
  const withRank = ranked.map((r) => (r.orders > 0 ? { ...r, rank: ++rank } : r));
  return { sellers: withRank, unattributed: finish(unattributed) };
}

// ---------------------------------------------------------------------------
// Trends (Module 9)
// ---------------------------------------------------------------------------

export interface ProfilePoint {
  label: string;
  revenue: number;
  orders: number;
  units: number;
}

export function weekdayProfile(scoped: ScopedOrder[]): ProfilePoint[] {
  const out = WEEKDAYS.map((label) => ({ label, revenue: 0, orders: 0, units: 0 }));
  for (const s of scoped) {
    if (s.voided) continue;
    const p = manilaParts(s.order.createdAt);
    if (!p) continue;
    out[p.weekday].revenue += scopedRevenue(s);
    out[p.weekday].orders += 1;
    out[p.weekday].units += scopedUnits(s);
  }
  // Business week order: Mon..Sun
  return [...out.slice(1), out[0]].map((p) => ({ ...p, revenue: money(p.revenue) }));
}

export function hourProfile(scoped: ScopedOrder[]): ProfilePoint[] {
  const out = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, revenue: 0, orders: 0, units: 0 }));
  for (const s of scoped) {
    if (s.voided) continue;
    const p = manilaParts(s.order.createdAt);
    if (!p) continue;
    out[p.hour].revenue += scopedRevenue(s);
    out[p.hour].orders += 1;
    out[p.hour].units += scopedUnits(s);
  }
  return out.map((p) => ({ ...p, revenue: money(p.revenue) }));
}

export interface PeakDay {
  day: string;
  revenue: number;
  orders: number;
}

export function peakDays(scoped: ScopedOrder[], limit = 5): PeakDay[] {
  const map = new Map<string, PeakDay>();
  for (const s of scoped) {
    if (s.voided) continue;
    const day = manilaDayKey(s.order.createdAt);
    if (!day) continue;
    const d = map.get(day) ?? { day, revenue: 0, orders: 0 };
    d.revenue += scopedRevenue(s);
    d.orders += 1;
    map.set(day, d);
  }
  return [...map.values()]
    .map((d) => ({ ...d, revenue: money(d.revenue) }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

export interface Seasonality {
  sufficient: boolean;
  historyMonths: number;
  months: ProfilePoint[];
}

/** Minimum history before month-of-year averages are shown. */
export const MIN_SEASONAL_MONTHS = 12;

/** Average revenue per calendar month across all years of history. */
export function seasonality(scoped: ScopedOrder[], now: Date): Seasonality {
  const valid = scoped.filter((s) => !s.voided);
  const first = valid.reduce((min, s) => Math.min(min, new Date(s.order.createdAt).getTime()), Infinity);
  const historyMonths = Number.isFinite(first) ? Math.floor((now.getTime() - first) / (DAYS_PER_MONTH * 86_400_000)) : 0;
  const totals = MONTHS.map((label) => ({ label, revenue: 0, orders: 0, units: 0 }));
  const yearsPerMonth = MONTHS.map(() => new Set<number>());
  for (const s of valid) {
    const p = manilaParts(s.order.createdAt);
    if (!p) continue;
    totals[p.month - 1].revenue += scopedRevenue(s);
    totals[p.month - 1].orders += 1;
    totals[p.month - 1].units += scopedUnits(s);
    yearsPerMonth[p.month - 1].add(p.year);
  }
  const months = totals.map((t, i) => {
    const n = Math.max(1, yearsPerMonth[i].size);
    return { label: t.label, revenue: money(t.revenue / n), orders: Math.round((t.orders / n) * 10) / 10, units: Math.round((t.units / n) * 10) / 10 };
  });
  return { sufficient: historyMonths >= MIN_SEASONAL_MONTHS, historyMonths, months };
}

// ---------------------------------------------------------------------------
// Filter options
// ---------------------------------------------------------------------------

export function distinctValues(orders: SalesOrder[], pick: (o: SalesOrder) => string | null): string[] {
  const set = new Set<string>();
  for (const o of orders) {
    const v = pick(o);
    if (v) set.add(v);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}
