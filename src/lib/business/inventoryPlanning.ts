// Smart inventory planning (Module 8). Every number here is an ESTIMATE derived from sales velocity:
// average daily units sold over a look-back window, projected over a target coverage period.
import { MS_PER_DAY, isVoided, type SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import { itemSkuKey, type Sku, type SkuIndex } from './salesAnalytics';

export interface PlanningSettings {
  /** Days of history used to measure sales velocity. */
  lookbackDays: number;
  /** Days of stock the business wants on hand after restocking. */
  coverageDays: number;
  /** Stock at or below this is "low stock" regardless of velocity. */
  lowStockThreshold: number;
}

export const DEFAULT_PLANNING: PlanningSettings = { lookbackDays: 90, coverageDays: 14, lowStockThreshold: 5 };
export const COVERAGE_PRESETS = [7, 14, 30] as const;

/** Below this much store history, no recommendation is generated at all. */
export const MIN_HISTORY_DAYS = 14;
/** Below this many counted orders in the window, no recommendation is generated at all. */
export const MIN_ORDERS = 5;
/** A SKU with less than this many days of stock left is low on stock even above the threshold. */
export const LOW_COVER_DAYS = 7;
/** Overstock when stock lasts longer than max(coverage * factor, floor) days. */
export const OVERSTOCK_FACTOR = 3;
export const OVERSTOCK_FLOOR_DAYS = 90;

export type PlanStatus =
  | 'insufficient_data'
  | 'out_of_stock'
  | 'low_stock'
  | 'reorder'
  | 'overstock'
  | 'no_recent_sales'
  | 'healthy';

export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = {
  insufficient_data: 'Not enough data',
  out_of_stock: 'Out of stock',
  low_stock: 'Low stock',
  reorder: 'Restock soon',
  overstock: 'Possible overstock',
  no_recent_sales: 'No recent sales',
  healthy: 'Healthy',
};

export interface PlanRow {
  sku: Sku;
  stock: number;
  unitsInWindow: number;
  avgDaily: number;
  avgWeekly: number;
  avgMonthly: number;
  /** null when nothing sold in the window (stock would last indefinitely). */
  daysOfStock: number | null;
  /** Estimated units needed for the coverage period; null when data is insufficient. */
  forecastDemand: number | null;
  /** Estimated units to order; null when data is insufficient. */
  suggestedRestock: number | null;
  status: PlanStatus;
  isLowStock: boolean;
  isOverstock: boolean;
}

export interface InventoryPlan {
  rows: PlanRow[];
  historyDays: number;
  ordersInWindow: number;
  sufficient: boolean;
  /** Shown instead of recommendations when data is insufficient. */
  message: string | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function sanitizeSettings(s: Partial<PlanningSettings>): PlanningSettings {
  const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
  };
  return {
    lookbackDays: clamp(s.lookbackDays, 7, 730, DEFAULT_PLANNING.lookbackDays),
    coverageDays: clamp(s.coverageDays, 1, 365, DEFAULT_PLANNING.coverageDays),
    lowStockThreshold: clamp(s.lowStockThreshold, 0, 100_000, DEFAULT_PLANNING.lowStockThreshold),
  };
}

export function planInventory(
  orders: SalesOrder[],
  skus: Sku[],
  index: SkuIndex,
  rawSettings: Partial<PlanningSettings>,
  now: Date,
): InventoryPlan {
  const settings = sanitizeSettings(rawSettings);
  const nowMs = now.getTime();
  const windowStart = nowMs - settings.lookbackDays * MS_PER_DAY;

  const counted = orders.filter((o) => !isVoided(o) && Number.isFinite(new Date(o.createdAt).getTime()));
  const firstMs = counted.reduce((m, o) => Math.min(m, new Date(o.createdAt).getTime()), Infinity);
  const historyDays = Number.isFinite(firstMs)
    ? Math.min(settings.lookbackDays, Math.max(0, (nowMs - firstMs) / MS_PER_DAY))
    : 0;

  const units = new Map<string, number>();
  let ordersInWindow = 0;
  for (const o of counted) {
    const t = new Date(o.createdAt).getTime();
    if (t < windowStart || t > nowMs) continue;
    ordersInWindow += 1;
    for (const it of o.items) {
      const k = itemSkuKey(it, index);
      units.set(k, (units.get(k) ?? 0) + it.quantity);
    }
  }

  const sufficient = historyDays >= MIN_HISTORY_DAYS && ordersInWindow >= MIN_ORDERS;
  const message = sufficient
    ? null
    : `Not enough sales history yet for reliable estimates (need at least ${MIN_HISTORY_DAYS} days and ${MIN_ORDERS} orders; ` +
      `have ${Math.floor(historyDays)} days and ${ordersInWindow} orders). Stock levels and alerts are still shown.`;

  const rows = skus
    .filter((s) => !s.archived)
    .map((sku): PlanRow => {
      const stock = Math.max(0, sku.stock);
      const sold = units.get(sku.key) ?? 0;
      const avgDaily = historyDays > 0 ? sold / historyDays : 0;
      const daysOfStock = avgDaily > 0 ? stock / avgDaily : null;
      const isLowStock = stock > 0 && (stock <= settings.lowStockThreshold || (sufficient && daysOfStock !== null && daysOfStock < LOW_COVER_DAYS));
      const overstockDays = Math.max(settings.coverageDays * OVERSTOCK_FACTOR, OVERSTOCK_FLOOR_DAYS);
      const isOverstock = sufficient && stock > settings.lowStockThreshold && (daysOfStock === null ? sold === 0 : daysOfStock > overstockDays);

      const forecastDemand = sufficient ? Math.ceil(avgDaily * settings.coverageDays) : null;
      const suggestedRestock = forecastDemand === null ? null : Math.max(0, forecastDemand - stock);

      let status: PlanStatus;
      if (stock <= 0) status = 'out_of_stock';
      else if (isLowStock) status = 'low_stock';
      else if (!sufficient) status = 'insufficient_data';
      else if (suggestedRestock !== null && suggestedRestock > 0) status = 'reorder';
      else if (sold === 0) status = 'no_recent_sales';
      else if (isOverstock) status = 'overstock';
      else status = 'healthy';

      return {
        sku,
        stock,
        unitsInWindow: sold,
        avgDaily: round1(avgDaily),
        avgWeekly: round1(avgDaily * 7),
        avgMonthly: round1(avgDaily * 30.4375),
        daysOfStock: daysOfStock === null ? null : round1(daysOfStock),
        forecastDemand,
        suggestedRestock,
        status,
        isLowStock,
        isOverstock,
      };
    });

  return { rows, historyDays: round1(historyDays), ordersInWindow, sufficient, message };
}
