// At-a-glance numbers for the admin dashboard home: today / this week / this month with their usual
// baselines, a short daily trend, what needs action, stock alerts and this month's best sellers.
// Built from the same helpers as Sales Overview, so the figures always match the full reports.
import { MS_PER_DAY } from '../../../supabase/functions/_shared/salesCore';
import type { SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import { bucketStart, growthBaseline, nextBucket, type RangePreset } from './dateRanges';
import { DEFAULT_PLANNING } from './inventoryPlanning';
import {
  EMPTY_FILTERS,
  applyFilters,
  compareMetric,
  computeKpis,
  indexSkus,
  productSalesTable,
  salesSeries,
  withinRange,
  type MetricComparison,
  type SeriesPoint,
  type Sku,
} from './salesAnalytics';

export const QUICK_TREND_DAYS = 14;
const TOP_PRODUCTS = 3;
const TO_SHIP_STATUSES = new Set(['confirmed', 'processing']);

export type QuickPeriodId = 'today' | 'week' | 'month';

export interface QuickPeriod {
  id: QuickPeriodId;
  label: string;
  preset: RangePreset;
  revenue: number;
  orders: number;
  comparison: MetricComparison;
  baselineLabel: string;
}

export interface QuickTopProduct {
  key: string;
  label: string;
  units: number;
  revenue: number;
}

export interface TrendSummary {
  revenue: number;
  orders: number;
  avgPerDay: number;
  /** Highest-revenue day, or null when there were no sales. */
  bestDay: { label: string; revenue: number } | null;
}

export interface QuickView {
  periods: QuickPeriod[];
  trend: SeriesPoint[];
  trendSummary: TrendSummary;
  attention: { toConfirm: number; toShip: number };
  stock: { low: number; out: number; threshold: number };
  topProducts: QuickTopProduct[];
}

const PERIODS: { id: QuickPeriodId; label: string; preset: RangePreset }[] = [
  { id: 'today', label: 'Today', preset: 'today' },
  { id: 'week', label: 'This week', preset: 'this_week' },
  { id: 'month', label: 'This month', preset: 'this_month' },
];

const skuName = (sku: Sku): string => (sku.variationName ? `${sku.productName} · ${sku.variationName}` : sku.productName);

export function buildQuickView(orders: SalesOrder[], skus: Sku[], now: Date): QuickView {
  const index = indexSkus(skus);
  const scoped = applyFilters(orders, EMPTY_FILTERS, index);

  const periods: QuickPeriod[] = PERIODS.map(({ id, label, preset }) => {
    const baseline = growthBaseline({ preset }, now);
    const current = computeKpis(withinRange(scoped, baseline.current));
    const previous = baseline.previous ? computeKpis(withinRange(scoped, baseline.previous)) : null;
    return {
      id,
      label,
      preset,
      revenue: current.revenue,
      orders: current.orders,
      comparison: compareMetric(current.revenue, previous?.revenue ?? 0),
      baselineLabel: baseline.label,
    };
  });

  const todayStart = bucketStart(now, 'day');
  const trendRange = {
    start: new Date(todayStart.getTime() - (QUICK_TREND_DAYS - 1) * MS_PER_DAY),
    end: nextBucket(todayStart, 'day'),
  };
  const trend = salesSeries(scoped, trendRange, 'day');
  const trendSummary = summarizeTrend(trend);

  const live = scoped.filter((s) => !s.voided);
  const attention = {
    toConfirm: live.filter((s) => s.order.orderStatus === 'new').length,
    toShip: live.filter((s) => TO_SHIP_STATUSES.has(s.order.orderStatus)).length,
  };

  const threshold = DEFAULT_PLANNING.lowStockThreshold;
  const active = skus.filter((s) => !s.archived);
  const stock = {
    low: active.filter((s) => s.stock > 0 && s.stock <= threshold).length,
    out: active.filter((s) => s.stock <= 0).length,
    threshold,
  };

  const month = growthBaseline({ preset: 'this_month' }, now).current;
  const topProducts = productSalesTable(withinRange(scoped, month), skus, index, month)
    .filter((r) => r.units > 0)
    .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
    .slice(0, TOP_PRODUCTS)
    .map((r) => ({ key: r.sku.key, label: skuName(r.sku), units: r.units, revenue: r.revenue }));

  return { periods, trend, trendSummary, attention, stock, topProducts };
}

export function summarizeTrend(trend: SeriesPoint[]): TrendSummary {
  const revenue = trend.reduce((sum, p) => sum + p.revenue, 0);
  const orders = trend.reduce((sum, p) => sum + p.orders, 0);
  const best = trend.reduce<SeriesPoint | null>((top, p) => (p.revenue > (top?.revenue ?? 0) ? p : top), null);
  return {
    revenue: Math.round(revenue * 100) / 100,
    orders,
    avgPerDay: trend.length ? Math.round((revenue / trend.length) * 100) / 100 : 0,
    bestDay: best ? { label: best.label, revenue: best.revenue } : null,
  };
}
