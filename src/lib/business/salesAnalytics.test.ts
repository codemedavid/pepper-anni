import { describe, it, expect } from 'vitest';
import {
  EMPTY_FILTERS,
  UNATTRIBUTED_ID,
  applyFilters,
  breakdown,
  buildSkus,
  byPaymentMethod,
  compareKpis,
  compareMetric,
  computeKpis,
  indexSkus,
  productRankings,
  productSalesTable,
  salesSeries,
  seasonality,
  sellerPerformance,
  skuUnitsSeries,
  weekdayProfile,
  withinRange,
} from './salesAnalytics';
import { planInventory, MIN_ORDERS } from './inventoryPlanning';
import { buildChangeSet, evaluateDraft, stockStatus } from './stockEdits';
import { resolveRange } from './dateRanges';
import { CATEGORIES, PRODUCTS, order } from './testFixtures';
import { skuKey } from '../../../supabase/functions/_shared/salesCore';

const skus = buildSkus(PRODUCTS, CATEGORIES);
const index = indexSkus(skus);
const DEC = resolveRange({ preset: 'custom', customStart: '2026-12-01', customEnd: '2026-12-31' }, new Date());

const multiProduct = order({
  id: 'm1',
  total_price: 1700, // 1000 + 800 - 100 discount
  discount_applied: 100,
  shipping_fee: 150,
  order_items: [
    { product_id: 'p1', product_name: 'Tirzepatide', variation_id: 'v1', variation_name: '10mg', quantity: 2, price: 500, total: 1000 },
    { product_id: 'p2', product_name: 'BPC-157', variation_id: null, variation_name: null, quantity: 1, price: 800, total: 800 },
  ],
});

describe('computeKpis', () => {
  it('counts a multi-product order once (no duplicated revenue)', () => {
    const k = computeKpis(applyFilters([multiProduct], EMPTY_FILTERS, index));
    expect(k).toMatchObject({ revenue: 1850, orders: 1, units: 3, discounts: 100, shipping: 150, avgOrderValue: 1850 });
  });

  it('excludes cancelled, refunded and failed-payment orders from sales but reports them', () => {
    const orders = [
      order({ id: 'a' }),
      order({ id: 'b', order_status: 'cancelled' }),
      order({ id: 'c', order_status: 'delivered', payment_status: 'refunded' }),
      order({ id: 'd', order_status: 'new', payment_status: 'failed' }),
    ];
    const k = computeKpis(applyFilters(orders, EMPTY_FILTERS, index));
    expect(k.orders).toBe(1);
    expect(k.revenue).toBe(1150);
    expect(k.voidedOrders).toBe(3);
    expect(k.voidedValue).toBe(3450);
  });

  it('scopes revenue to matching lines when filtering by product', () => {
    const scoped = applyFilters([multiProduct], { ...EMPTY_FILTERS, productId: 'p2' }, index);
    expect(scoped).toHaveLength(1);
    const k = computeKpis(scoped);
    expect(k.revenue).toBe(800);
    expect(k.units).toBe(1);
    expect(k.discounts).toBeCloseTo(100 * (800 / 1800), 2);
  });

  it('filters by category, seller, payment, customer and order id', () => {
    const orders = [
      order({ id: 'aaa111', seller_id: 's1', customer_name: 'Maria' }),
      order({ id: 'bbb222', payment_method_name: 'BDO', order_number: 'PA-0099' }),
    ];
    expect(applyFilters(orders, { ...EMPTY_FILTERS, categoryId: 'c2' }, index)).toHaveLength(0);
    expect(applyFilters(orders, { ...EMPTY_FILTERS, sellerId: 's1' }, index).map((s) => s.order.id)).toEqual(['aaa111']);
    expect(applyFilters(orders, { ...EMPTY_FILTERS, sellerId: UNATTRIBUTED_ID }, index).map((s) => s.order.id)).toEqual(['bbb222']);
    expect(applyFilters(orders, { ...EMPTY_FILTERS, paymentMethod: 'BDO' }, index)).toHaveLength(1);
    expect(applyFilters(orders, { ...EMPTY_FILTERS, customer: 'mar' }, index)).toHaveLength(1);
    expect(applyFilters(orders, { ...EMPTY_FILTERS, orderQuery: '0099' }, index)).toHaveLength(1);
    expect(applyFilters(orders, { ...EMPTY_FILTERS, orderQuery: 'aaa' }, index)).toHaveLength(1);
  });
});

describe('compareMetric', () => {
  it('does not invent a growth % against a zero baseline', () => {
    expect(compareMetric(500, 0)).toMatchObject({ pct: null, trend: 'new', diff: 500 });
    expect(compareMetric(0, 0)).toMatchObject({ pct: null, trend: 'none', diff: 0 });
  });
  it('computes growth and decline', () => {
    expect(compareMetric(150, 100)).toMatchObject({ pct: 50, trend: 'up' });
    expect(compareMetric(50, 100)).toMatchObject({ pct: -50, trend: 'down' });
    const c = compareKpis(
      { revenue: 200, orders: 2, units: 4, avgOrderValue: 100, discounts: 0, shipping: 0, voidedOrders: 0, voidedValue: 0 },
      { revenue: 100, orders: 2, units: 2, avgOrderValue: 50, discounts: 0, shipping: 0, voidedOrders: 0, voidedValue: 0 },
    );
    expect(c.orders.trend).toBe('flat');
    expect(c.avgOrderValue.pct).toBe(100);
  });
});

describe('series and breakdowns', () => {
  it('buckets by Manila day and skips voided orders', () => {
    const orders = [
      order({ id: 'a', created_at: '2026-12-01T17:00:00Z' }), // Dec 2 Manila
      order({ id: 'b', created_at: '2026-12-02T03:00:00Z' }), // Dec 2 Manila
      order({ id: 'c', created_at: '2026-12-02T03:00:00Z', order_status: 'cancelled' }),
    ];
    const series = salesSeries(applyFilters(orders, EMPTY_FILTERS, index), DEC, 'day');
    expect(series).toHaveLength(31);
    expect(series[1]).toMatchObject({ key: '2026-12-02', orders: 2, revenue: 2300 });
    expect(series[0].orders).toBe(0);
  });

  it('breaks down by payment method with shares', () => {
    const orders = [order({ id: 'a' }), order({ id: 'b', payment_method_name: 'BDO', total_price: 3000 })];
    const segs = breakdown(applyFilters(orders, EMPTY_FILTERS, index), byPaymentMethod);
    expect(segs[0]).toMatchObject({ label: 'BDO', orders: 1 });
    expect(segs[0].share + segs[1].share).toBeCloseTo(1);
  });

  it('counts units per SKU per period', () => {
    const orders = [order({ id: 'a', created_at: '2026-12-01T02:00:00Z' }), order({ id: 'b', created_at: '2026-12-20T02:00:00Z' })];
    const series = skuUnitsSeries(applyFilters(orders, EMPTY_FILTERS, index), skuKey('p1', 'v1'), index, DEC, 'month');
    expect(series).toEqual([expect.objectContaining({ label: 'Dec 2026', units: 4, orders: 2 })]);
  });

  it('builds weekday profiles in business week order', () => {
    const profile = weekdayProfile(applyFilters([order({ created_at: '2026-12-14T02:00:00Z' })], EMPTY_FILTERS, index));
    expect(profile[0]).toMatchObject({ label: 'Mon', orders: 1 });
  });

  it('only reports seasonality with 12+ months of history', () => {
    const s = seasonality(applyFilters([order()], EMPTY_FILTERS, index), new Date('2026-12-17T00:00:00Z'));
    expect(s.sufficient).toBe(false);
  });
});

describe('productSalesTable', () => {
  it('lists every variant including zero sales, plus archived SKUs', () => {
    const orders = [
      multiProduct,
      order({ id: 'z', order_items: [{ product_id: 'gone', product_name: 'Old Kit', variation_id: null, variation_name: null, quantity: 1, price: 100, total: 100 }], total_price: 100 }),
    ];
    const rows = productSalesTable(withinRange(applyFilters(orders, EMPTY_FILTERS, index), DEC), skus, index, DEC);
    const byKey = new Map(rows.map((r) => [r.sku.key, r]));
    expect(rows).toHaveLength(4);
    expect(byKey.get(skuKey('p1', 'v1'))).toMatchObject({ units: 2, revenue: 1000 });
    expect(byKey.get(skuKey('p1', 'v2'))).toMatchObject({ units: 0, revenue: 0 });
    expect(byKey.get(skuKey('gone', null))?.sku.archived).toBe(true);
    const shareSum = rows.reduce((s, r) => s + r.share, 0);
    expect(shareSum).toBeCloseTo(1);
    expect(byKey.get(skuKey('p1', 'v1'))?.avgMonthlyUnits).not.toBeNull();
  });

  it('matches legacy lines without variation_id by variation name', () => {
    const legacy = order({ order_items: [{ product_id: 'p1', product_name: 'Tirzepatide', variation_id: null, variation_name: '20MG', quantity: 1, price: 900, total: 900 }] });
    const rows = productSalesTable(applyFilters([legacy], EMPTY_FILTERS, index), skus, index, DEC);
    expect(rows.find((r) => r.sku.key === skuKey('p1', 'v2'))?.units).toBe(1);
  });
});

describe('productRankings', () => {
  it('ranks by metric and detects increasing / decreasing demand', () => {
    const cur = productSalesTable(applyFilters([multiProduct], EMPTY_FILTERS, index), skus, index, DEC);
    const prev = productSalesTable(
      applyFilters([order({ order_items: [{ product_id: 'p2', product_name: 'BPC-157', quantity: 5, price: 800, total: 4000 }], total_price: 4000 })], EMPTY_FILTERS, index),
      skus,
      index,
      DEC,
    );
    const r = productRankings(cur, prev, 'units', 31);
    expect(r.top[0].sku.key).toBe(skuKey('p1', 'v1'));
    expect(r.increasing.map((x) => x.sku.key)).toEqual([skuKey('p1', 'v1')]);
    expect(r.decreasing.map((x) => x.sku.key)).toEqual([skuKey('p2', null)]);
    expect(r.zeroSales.map((x) => x.sku.key)).toEqual([skuKey('p1', 'v2')]);
    const byRevenue = productRankings(cur, prev, 'revenue', 31);
    expect(byRevenue.top[0].sku.key).toBe(skuKey('p1', 'v1'));
  });
});

describe('sellerPerformance', () => {
  it('ranks sellers and keeps unattributed orders separate', () => {
    const orders = [order({ id: 'a', seller_id: 's1' }), order({ id: 'b', seller_id: 's1' }), order({ id: 'c' })];
    const res = sellerPerformance(applyFilters(orders, EMPTY_FILTERS, index), [
      { id: 's1', name: 'Ana', code: 'ANA', active: true },
      { id: 's2', name: 'Ben', code: null, active: true },
    ]);
    expect(res.sellers[0]).toMatchObject({ name: 'Ana', orders: 2, revenue: 2300, rank: 1, avgOrderValue: 1150 });
    expect(res.sellers[1]).toMatchObject({ name: 'Ben', orders: 0, rank: null });
    expect(res.unattributed).toMatchObject({ orders: 1, revenue: 1150 });
  });
});

describe('planInventory', () => {
  const now = new Date('2026-12-31T00:00:00Z');

  it('refuses to recommend with insufficient history', () => {
    const plan = planInventory([order({ created_at: '2026-12-30T00:00:00Z' })], skus, index, {}, now);
    expect(plan.sufficient).toBe(false);
    expect(plan.message).toMatch(/Not enough sales history/);
    expect(plan.rows.every((r) => r.suggestedRestock === null)).toBe(true);
    // stock alerts still work
    expect(plan.rows.find((r) => r.sku.key === skuKey('p1', 'v2'))?.status).toBe('low_stock');
  });

  it('suggests restock from velocity and coverage', () => {
    // 30 days of history, 10mg sells 2/day (one order of 2 units per day)
    const orders = Array.from({ length: 30 }, (_, i) =>
      order({ id: `d${i}`, created_at: new Date(now.getTime() - (i + 0.5) * 86_400_000).toISOString() }),
    );
    expect(orders.length).toBeGreaterThanOrEqual(MIN_ORDERS);
    const plan = planInventory(orders, skus, index, { lookbackDays: 30, coverageDays: 14 }, now);
    expect(plan.sufficient).toBe(true);
    const row = plan.rows.find((r) => r.sku.key === skuKey('p1', 'v1'))!;
    expect(row.avgDaily).toBeCloseTo(2, 0);
    expect(row.daysOfStock).toBeCloseTo(10, 0); // 20 in stock
    expect(row.forecastDemand).toBe(29); // ceil(~2.02 * 14)
    expect(row.suggestedRestock).toBe(9);
    expect(row.status).toBe('reorder');
    const bpc = plan.rows.find((r) => r.sku.key === skuKey('p2', null))!;
    expect(bpc.status).toBe('no_recent_sales');
  });
});

describe('stock edits', () => {
  it('validates set / add drafts', () => {
    expect(evaluateDraft({ mode: 'set', raw: '' }, 5)).toEqual({ status: 'unchanged' });
    expect(evaluateDraft({ mode: 'set', raw: '5' }, 5)).toEqual({ status: 'unchanged' });
    expect(evaluateDraft({ mode: 'set', raw: '-1' }, 5)).toMatchObject({ status: 'invalid' });
    expect(evaluateDraft({ mode: 'set', raw: '2.5' }, 5)).toMatchObject({ status: 'invalid' });
    expect(evaluateDraft({ mode: 'set', raw: '12' }, 5)).toEqual({ status: 'valid', value: 12, newStock: 12 });
    expect(evaluateDraft({ mode: 'add', raw: '10' }, 5)).toEqual({ status: 'valid', value: 10, newStock: 15 });
    expect(evaluateDraft({ mode: 'add', raw: '-3' }, 5)).toMatchObject({ status: 'invalid' });
  });

  it('builds a change set with the expected (seen) stock for concurrency checks', () => {
    const { changes, errors } = buildChangeSet(
      {
        [skuKey('p1', 'v1')]: { mode: 'add', raw: '5' },
        [skuKey('p2', null)]: { mode: 'set', raw: 'abc' },
        [skuKey('p1', 'v2')]: { mode: 'set', raw: '3' },
      },
      index.byKey,
    );
    expect(changes).toEqual([
      { key: skuKey('p1', 'v1'), productId: 'p1', variationId: 'v1', mode: 'add', value: 5, expected: 20, newStock: 25 },
    ]);
    expect(Object.keys(errors)).toEqual([skuKey('p2', null)]);
  });

  it('keeps the stock the admin saw as `expected`, even after a background refresh changed it', () => {
    // Admin started editing BPC-157 when it showed 12; a refresh since then shows 8 (catalog fixture).
    const { changes } = buildChangeSet({ [skuKey('p2', null)]: { mode: 'set', raw: '30', baseline: 12 } }, index.byKey);
    expect(changes).toEqual([
      { key: skuKey('p2', null), productId: 'p2', variationId: null, mode: 'set', value: 30, expected: 12, newStock: 30 },
    ]);
  });

  it('classifies stock status', () => {
    expect(stockStatus(0, 5)).toBe('out');
    expect(stockStatus(5, 5)).toBe('low');
    expect(stockStatus(6, 5)).toBe('ok');
  });
});
