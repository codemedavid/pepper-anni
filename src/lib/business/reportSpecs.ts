// Excel report definitions (Module 11). Pure: builds typed sheet specs from real order data; the
// exceljs writer (excelExport.ts) only formats them. Kept separate so every report is unit-tested.
import {
  MANILA_OFFSET_MS,
  formatManilaDateTime,
  itemLabel,
  orderUnits,
  salesStatusLabel,
  type SalesOrder,
} from '../../../supabase/functions/_shared/salesCore';
import { autoGranularity, formatRange, resolveRange, type DateRange, type Granularity, type RangeSelection } from './dateRanges';
import {
  EMPTY_FILTERS,
  UNATTRIBUTED_LABEL,
  applyFilters,
  buildSkus,
  indexSkus,
  productSalesTable,
  salesSeries,
  sellerPerformance,
  withinRange,
  type CatalogProduct,
  type Category,
  type SalesFilters,
  type ScopedOrder,
  type Seller,
  type Sku,
  type SkuIndex,
} from './salesAnalytics';
import { DEFAULT_PLANNING, PLAN_STATUS_LABEL, planInventory, type InventoryPlan, type PlanningSettings } from './inventoryPlanning';

export type ColumnType = 'text' | 'id' | 'money' | 'int' | 'decimal' | 'pct' | 'datetime' | 'date';
export type Cell = string | number | Date | null;

export interface ColumnSpec {
  header: string;
  type: ColumnType;
  width: number;
  /** Add a total for this column in the totals row. */
  total?: boolean;
}

export interface SheetSpec {
  name: string;
  columns: ColumnSpec[];
  rows: Cell[][];
  /** Only rows whose column index `column` equals `equals` are totalled (e.g. counted sales only). */
  totalsWhere?: { column: number; equals: string };
  totalsLabel?: string;
}

export interface ReportSpec {
  title: string;
  fileName: string;
  sheets: SheetSpec[];
}

export type ReportKind =
  | 'transactions'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'products'
  | 'sellers'
  | 'inventory'
  | 'custom';

interface ReportMeta {
  label: string;
  description: string;
  usesRange: boolean;
  usesFilters: boolean;
}

export const REPORTS: Record<ReportKind, ReportMeta> = {
  transactions: {
    label: 'Complete transactions',
    description: 'Every order and line item ever recorded, with all summaries.',
    usesRange: false,
    usesFilters: false,
  },
  daily: { label: 'Daily sales', description: 'Sales per day, with the orders behind them.', usesRange: true, usesFilters: true },
  weekly: { label: 'Weekly sales', description: 'Sales per week (Mon–Sun), with orders.', usesRange: true, usesFilters: true },
  monthly: { label: 'Monthly sales', description: 'Sales per month, with orders.', usesRange: true, usesFilters: true },
  yearly: { label: 'Yearly sales', description: 'Sales per year, with orders.', usesRange: true, usesFilters: true },
  products: { label: 'Product sales', description: 'Units and revenue for every product and variant.', usesRange: true, usesFilters: true },
  sellers: { label: 'Seller performance', description: 'Orders, units, revenue and rank per seller.', usesRange: true, usesFilters: true },
  inventory: {
    label: 'Inventory',
    description: 'Current stock with estimated demand and restock suggestions.',
    usesRange: false,
    usesFilters: false,
  },
  custom: {
    label: 'Custom filtered report',
    description: 'Everything matching the current period and filters, on every sheet.',
    usesRange: true,
    usesFilters: true,
  },
};

export interface ReportContext {
  allOrders: SalesOrder[];
  /** Orders after the current filters, limited to `range`. */
  inRange: ScopedOrder[];
  range: DateRange;
  skus: Sku[];
  index: SkuIndex;
  sellers: Seller[];
  plan: InventoryPlan;
  now: Date;
  filterSummary: string[];
}

/** Excel has no time zones: write Manila wall-clock time. */
export const toExcelDate = (iso: string | null): Date | null => {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? new Date(ms + MANILA_OFFSET_MS) : null;
};

const COUNTED = 'Counted';

function sellerNameOf(sellers: Seller[]) {
  const names = new Map(sellers.map((s) => [s.id, s.name]));
  return (o: SalesOrder) => (o.sellerId ? (names.get(o.sellerId) ?? 'Removed seller') : UNATTRIBUTED_LABEL);
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

const ORDER_COLUMNS: ColumnSpec[] = [
  { header: 'Order ID', type: 'id', width: 38 },
  { header: 'Order Number', type: 'id', width: 16 },
  { header: 'Order Date (Manila)', type: 'datetime', width: 18 },
  { header: 'Customer Name', type: 'text', width: 24 },
  { header: 'Complete Address', type: 'text', width: 48 },
  { header: 'Contact Number', type: 'id', width: 16 },
  { header: 'Email', type: 'text', width: 26 },
  { header: 'Products Ordered', type: 'text', width: 48 },
  { header: 'Total Quantity', type: 'int', width: 10, total: true },
  { header: 'Subtotal', type: 'money', width: 14, total: true },
  { header: 'Discount', type: 'money', width: 12, total: true },
  { header: 'Shipping Fee', type: 'money', width: 12, total: true },
  { header: 'Total Amount', type: 'money', width: 14, total: true },
  { header: 'Payment Option', type: 'text', width: 16 },
  { header: 'Payment Status', type: 'text', width: 14 },
  { header: 'Order Status', type: 'text', width: 14 },
  { header: 'Sales Status', type: 'text', width: 12 },
  { header: 'Seller', type: 'text', width: 18 },
  { header: 'Promo Code', type: 'text', width: 14 },
  { header: 'Last Updated (Manila)', type: 'datetime', width: 18 },
];

export function ordersSheet(scoped: ScopedOrder[], sellers: Seller[]): SheetSpec {
  const sellerOf = sellerNameOf(sellers);
  const rows = scoped.map(({ order: o }) => [
    o.id,
    o.orderNumber ?? '',
    toExcelDate(o.createdAt),
    o.customerName,
    o.address,
    o.customerPhone,
    o.customerEmail,
    o.items.map((it) => `${itemLabel(it)} x${it.quantity}`).join('; '),
    orderUnits(o),
    o.subtotal,
    o.discount,
    o.shippingFee,
    o.total,
    o.paymentMethod ?? '',
    o.paymentStatus,
    o.orderStatus,
    salesStatusLabel(o),
    sellerOf(o),
    o.promoCode ?? '',
    toExcelDate(o.updatedAt),
  ]);
  return {
    name: 'Orders',
    columns: ORDER_COLUMNS,
    rows,
    totalsWhere: { column: 16, equals: COUNTED },
    totalsLabel: 'Totals (counted sales)',
  };
}

const ITEM_COLUMNS: ColumnSpec[] = [
  { header: 'Order Item ID', type: 'id', width: 40 },
  { header: 'Order ID', type: 'id', width: 38 },
  { header: 'Order Number', type: 'id', width: 16 },
  { header: 'Order Date (Manila)', type: 'datetime', width: 18 },
  { header: 'Customer Name', type: 'text', width: 24 },
  { header: 'Product', type: 'text', width: 28 },
  { header: 'Variant / Strength', type: 'text', width: 18 },
  { header: 'Quantity', type: 'int', width: 10, total: true },
  { header: 'Unit Price', type: 'money', width: 13 },
  { header: 'Line Subtotal', type: 'money', width: 14, total: true },
  { header: 'Payment Status', type: 'text', width: 14 },
  { header: 'Order Status', type: 'text', width: 14 },
  { header: 'Sales Status', type: 'text', width: 12 },
  { header: 'Seller', type: 'text', width: 18 },
];

export function orderItemsSheet(scoped: ScopedOrder[], sellers: Seller[]): SheetSpec {
  const sellerOf = sellerNameOf(sellers);
  const rows = scoped.flatMap(({ order: o, items }) =>
    items.map((it) => [
      it.id,
      o.id,
      o.orderNumber ?? '',
      toExcelDate(o.createdAt),
      o.customerName,
      it.productName,
      it.variationName ?? '',
      it.quantity,
      it.unitPrice,
      it.lineTotal,
      o.paymentStatus,
      o.orderStatus,
      salesStatusLabel(o),
      sellerOf(o),
    ]),
  );
  return {
    name: 'Order Items',
    columns: ITEM_COLUMNS,
    rows,
    totalsWhere: { column: 12, equals: COUNTED },
    totalsLabel: 'Totals (counted sales)',
  };
}

const GRANULARITY_LABEL: Record<Granularity, string> = { day: 'Day', week: 'Week (Mon–Sun)', month: 'Month', year: 'Year' };

export function salesSummarySheet(scoped: ScopedOrder[], range: DateRange, g: Granularity): SheetSpec {
  const columns: ColumnSpec[] = [
    { header: GRANULARITY_LABEL[g], type: 'text', width: 18 },
    { header: 'Period Start', type: 'date', width: 13 },
    { header: 'Orders', type: 'int', width: 10, total: true },
    { header: 'Units Sold', type: 'int', width: 11, total: true },
    { header: 'Revenue', type: 'money', width: 15, total: true },
    { header: 'Average Order Value', type: 'money', width: 16 },
  ];
  const rows = salesSeries(scoped, range, g).map((p) => [
    p.label,
    toExcelDate(`${p.key}T00:00:00+08:00`),
    p.orders,
    p.units,
    p.revenue,
    p.orders ? Math.round((p.revenue / p.orders) * 100) / 100 : 0,
  ]);
  return { name: 'Sales Summary', columns, rows, totalsLabel: 'Totals' };
}

export function productSalesSheet(inRange: ScopedOrder[], skus: Sku[], index: SkuIndex, range: DateRange): SheetSpec {
  const columns: ColumnSpec[] = [
    { header: 'Product', type: 'text', width: 28 },
    { header: 'Variant / Strength', type: 'text', width: 18 },
    { header: 'Category', type: 'text', width: 18 },
    { header: 'Current Stock', type: 'int', width: 12 },
    { header: 'Quantity Sold', type: 'int', width: 12, total: true },
    { header: 'Revenue', type: 'money', width: 15, total: true },
    { header: '% of Revenue', type: 'pct', width: 12 },
    { header: 'Average Monthly Qty', type: 'decimal', width: 16 },
    { header: 'Orders', type: 'int', width: 10 },
  ];
  const rows = productSalesTable(inRange, skus, index, range).map((r) => [
    r.sku.productName,
    r.sku.variationName ?? '',
    r.sku.categoryName,
    r.sku.archived ? null : r.sku.stock,
    r.units,
    r.revenue,
    r.share,
    r.avgMonthlyUnits,
    r.orders,
  ]);
  return { name: 'Product Sales', columns, rows, totalsLabel: 'Totals' };
}

export function sellerSheet(inRange: ScopedOrder[], sellers: Seller[]): SheetSpec {
  const columns: ColumnSpec[] = [
    { header: 'Rank', type: 'int', width: 7 },
    { header: 'Seller', type: 'text', width: 22 },
    { header: 'Active', type: 'text', width: 8 },
    { header: 'Orders', type: 'int', width: 10, total: true },
    { header: 'Quantity Sold', type: 'int', width: 12, total: true },
    { header: 'Revenue', type: 'money', width: 15, total: true },
    { header: 'Average Order Value', type: 'money', width: 16 },
    { header: '% of Revenue', type: 'pct', width: 12 },
  ];
  const perf = sellerPerformance(inRange, sellers);
  const rows = [...perf.sellers, perf.unattributed].map((s) => [
    s.rank,
    s.name,
    s.key === perf.unattributed.key ? '' : s.active ? 'Yes' : 'No',
    s.orders,
    s.units,
    s.revenue,
    s.avgOrderValue,
    s.share,
  ]);
  return { name: 'Seller Performance', columns, rows, totalsLabel: 'Totals' };
}

export function inventorySheet(plan: InventoryPlan): SheetSpec {
  const columns: ColumnSpec[] = [
    { header: 'Product', type: 'text', width: 28 },
    { header: 'Variant / Strength', type: 'text', width: 18 },
    { header: 'Category', type: 'text', width: 18 },
    { header: 'Current Stock', type: 'int', width: 12, total: true },
    { header: 'Status', type: 'text', width: 18 },
    { header: 'Avg Daily Sales (est.)', type: 'decimal', width: 15 },
    { header: 'Avg Weekly Sales (est.)', type: 'decimal', width: 15 },
    { header: 'Avg Monthly Sales (est.)', type: 'decimal', width: 16 },
    { header: 'Days of Stock (est.)', type: 'decimal', width: 15 },
    { header: 'Forecast Demand (est.)', type: 'int', width: 15 },
    { header: 'Suggested Restock (est.)', type: 'int', width: 16, total: true },
  ];
  const rows = plan.rows.map((r) => [
    r.sku.productName,
    r.sku.variationName ?? '',
    r.sku.categoryName,
    r.stock,
    PLAN_STATUS_LABEL[r.status],
    r.avgDaily,
    r.avgWeekly,
    r.avgMonthly,
    r.daysOfStock,
    r.forecastDemand,
    r.suggestedRestock,
  ]);
  return { name: 'Inventory', columns, rows, totalsLabel: 'Totals' };
}

function infoSheet(title: string, ctx: ReportContext, kind: ReportKind): SheetSpec {
  const meta = REPORTS[kind];
  const rows: Cell[][] = [
    ['Report', title],
    ['Generated (Manila)', formatManilaDateTime(ctx.now)],
    ['Period', meta.usesRange ? formatRange(ctx.range) : 'All time'],
    ['Filters', meta.usesFilters && ctx.filterSummary.length ? ctx.filterSummary.join('; ') : 'None'],
    ['Revenue', 'Amount collected (order total incl. shipping). Cancelled, refunded and failed-payment orders are excluded.'],
    ['Product revenue', 'Line subtotal at the price paid (order discounts and shipping are reported separately).'],
    ['Orders sheet', 'Full order amounts. Product/category filters choose which orders are listed; per-item figures are on Order Items.'],
  ];
  if (kind === 'inventory' || kind === 'transactions') {
    rows.push(['Inventory estimates', ctx.plan.message ?? 'Demand and restock figures are estimates based on recent sales.']);
  }
  return {
    name: 'Report Info',
    columns: [
      { header: 'Item', type: 'text', width: 22 },
      { header: 'Value', type: 'text', width: 90 },
    ],
    rows,
  };
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

const GRANULARITY_OF: Partial<Record<ReportKind, Granularity>> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

function completeHistory(ctx: ReportContext): SheetSpec[] {
  const all = applyFilters(ctx.allOrders, EMPTY_FILTERS, ctx.index);
  const first = all.reduce((m, s) => Math.min(m, new Date(s.order.createdAt).getTime()), ctx.now.getTime());
  const range = { start: new Date(first), end: new Date(ctx.now.getTime() + 1) };
  return [
    ordersSheet(all, ctx.sellers),
    orderItemsSheet(all, ctx.sellers),
    salesSummarySheet(all, range, autoGranularity(range)),
    productSalesSheet(all, ctx.skus, ctx.index, range),
    sellerSheet(all, ctx.sellers),
    inventorySheet(ctx.plan),
  ];
}

function sheetsFor(kind: ReportKind, ctx: ReportContext): SheetSpec[] {
  const { inRange, range, skus, index, sellers, plan } = ctx;
  const granularity = GRANULARITY_OF[kind];
  if (granularity) {
    return [salesSummarySheet(inRange, range, granularity), ordersSheet(inRange, sellers), orderItemsSheet(inRange, sellers)];
  }
  switch (kind) {
    case 'products':
      return [productSalesSheet(inRange, skus, index, range)];
    case 'sellers':
      return [sellerSheet(inRange, sellers)];
    case 'inventory':
      return [inventorySheet(plan)];
    case 'custom':
      return [
        ordersSheet(inRange, sellers),
        orderItemsSheet(inRange, sellers),
        salesSummarySheet(inRange, range, autoGranularity(range)),
        productSalesSheet(inRange, skus, index, range),
        sellerSheet(inRange, sellers),
      ];
    default:
      return completeHistory(ctx);
  }
}

export function buildReport(kind: ReportKind, ctx: ReportContext): ReportSpec {
  const title = `Pepper Ani — ${REPORTS[kind].label}`;
  const stamp = formatManilaDateTime(ctx.now).slice(0, 10);
  const period = REPORTS[kind].usesRange ? `-${slug(formatRange(ctx.range))}` : '';
  return {
    title,
    fileName: `pepper-ani-${slug(REPORTS[kind].label)}${period}-${stamp}.xlsx`,
    sheets: [infoSheet(title, ctx, kind), ...sheetsFor(kind, ctx)],
  };
}

export interface ContextInput {
  orders: SalesOrder[];
  products: CatalogProduct[];
  categories: Category[];
  sellers: Seller[];
  selection: RangeSelection;
  filters: SalesFilters;
  filterSummary: string[];
  planning?: Partial<PlanningSettings>;
  now: Date;
}

/** Builds a report context from freshly loaded data (exports never use stale screen state). */
export function contextFrom(input: ContextInput): ReportContext {
  const skus = buildSkus(input.products, input.categories);
  const index = indexSkus(skus);
  const range = resolveRange(input.selection, input.now);
  return {
    allOrders: input.orders,
    inRange: withinRange(applyFilters(input.orders, input.filters, index), range),
    range,
    skus,
    index,
    sellers: input.sellers,
    plan: planInventory(input.orders, skus, index, input.planning ?? DEFAULT_PLANNING, input.now),
    now: input.now,
    filterSummary: input.filterSummary,
  };
}
