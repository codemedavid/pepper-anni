import { describe, expect, it } from 'vitest';
import { buildSkus, type CatalogProduct } from './salesAnalytics';
import { CATEGORIES, PRODUCTS, order } from './testFixtures';
import { buildQuickView, QUICK_TREND_DAYS, summarizeTrend } from './quickView';

// Thu 2026-12-17 12:00 Manila (04:00 UTC). Week starts Monday 2026-12-14; month starts 2026-12-01.
const NOW = new Date('2026-12-17T04:00:00Z');
const skus = buildSkus(PRODUCTS, CATEGORIES);

const paid = (id: string, createdAt: string, extra: Record<string, unknown> = {}) =>
  order({ id, created_at: createdAt, payment_status: 'paid', order_status: 'delivered', ...extra });

describe('buildQuickView', () => {
  it('totals today, this week and this month in Manila time and compares each with its baseline', () => {
    const orders = [
      paid('today', '2026-12-17T01:00:00Z'), // 09:00 Manila today
      paid('yesterday-morning', '2026-12-16T01:00:00Z'), // counted for "vs yesterday (same time)"
      paid('yesterday-evening', '2026-12-16T12:00:00Z'), // 20:00 Manila: after "now" yesterday, not counted
      paid('monday', '2026-12-14T03:00:00Z'),
      paid('early-month', '2026-12-02T03:00:00Z'),
      paid('last-month', '2026-11-05T03:00:00Z'),
    ];
    const view = buildQuickView(orders, skus, NOW);

    expect(view.periods.map((p) => [p.id, p.orders, p.revenue])).toEqual([
      ['today', 1, 1150],
      ['week', 4, 4600],
      ['month', 5, 5750],
    ]);
    expect(view.periods[0].comparison.previous).toBe(1150);
    expect(view.periods[0].comparison.trend).toBe('flat');
    expect(view.periods[2].comparison.previous).toBe(1150);
  });

  it('leaves cancelled, refunded and failed-payment orders out of sales', () => {
    const orders = [
      paid('ok', '2026-12-17T01:00:00Z'),
      order({ id: 'cancelled', created_at: '2026-12-17T01:00:00Z', order_status: 'cancelled' }),
      order({ id: 'refunded', created_at: '2026-12-17T01:00:00Z', payment_status: 'refunded', order_status: 'delivered' }),
      order({ id: 'failed', created_at: '2026-12-17T01:00:00Z', payment_status: 'failed' }),
    ];
    const today = buildQuickView(orders, skus, NOW).periods[0];
    expect(today.orders).toBe(1);
    expect(today.revenue).toBe(1150);
  });

  it('returns a daily revenue trend ending today', () => {
    const view = buildQuickView([paid('today', '2026-12-17T01:00:00Z')], skus, NOW);
    expect(view.trend).toHaveLength(QUICK_TREND_DAYS);
    expect(view.trend[view.trend.length - 1].key).toBe('2026-12-17');
    expect(view.trend[view.trend.length - 1].revenue).toBe(1150);
    expect(view.trend[0].revenue).toBe(0);
  });

  it('summarizes the trend: total, daily average and best day', () => {
    const point = (label: string, revenue: number, orders: number) => ({ key: label, label, revenue, orders, units: orders });
    expect(summarizeTrend([point('Dec 1', 100, 1), point('Dec 2', 400, 2), point('Dec 3', 0, 0), point('Dec 4', 300, 1)])).toEqual({
      revenue: 800,
      orders: 4,
      avgPerDay: 200,
      bestDay: { label: 'Dec 2', revenue: 400 },
    });
    expect(summarizeTrend([point('Dec 1', 0, 0)]).bestDay).toBeNull();
  });

  it('counts orders waiting to be confirmed or shipped', () => {
    const orders = [
      order({ id: 'n1', order_status: 'new' }),
      order({ id: 'n2', order_status: 'new' }),
      order({ id: 'nf', order_status: 'new', payment_status: 'failed' }),
      paid('c1', '2026-12-10T01:00:00Z', { order_status: 'confirmed' }),
      paid('p1', '2026-12-10T01:00:00Z', { order_status: 'processing' }),
      paid('s1', '2026-12-10T01:00:00Z', { order_status: 'shipped' }),
    ];
    expect(buildQuickView(orders, skus, NOW).attention).toEqual({ toConfirm: 2, toShip: 2 });
  });

  it('counts low and out-of-stock items from the live catalog', () => {
    const products: CatalogProduct[] = [
      ...PRODUCTS,
      { id: 'p3', name: 'GHK-Cu', categoryId: 'c2', imageUrl: null, stock: 0, basePrice: 900, available: true, variations: [] },
    ];
    const stock = buildQuickView([], buildSkus(products, CATEGORIES), NOW).stock;
    expect(stock).toEqual({ low: 1, out: 1, threshold: 5 });
  });

  it('ranks this month’s best sellers by units', () => {
    const orders = [
      paid('a', '2026-12-03T01:00:00Z'),
      paid('b', '2026-12-04T01:00:00Z', {
        order_items: [{ product_id: 'p2', product_name: 'BPC-157', variation_id: null, variation_name: null, quantity: 5, price: 800, total: 4000 }],
        total_price: 4000,
      }),
      paid('old', '2026-11-04T01:00:00Z', {
        order_items: [{ product_id: 'p1', product_name: 'Tirzepatide', variation_id: 'v2', variation_name: '20mg', quantity: 50, price: 900, total: 45000 }],
        total_price: 45000,
      }),
    ];
    const top = buildQuickView(orders, skus, NOW).topProducts;
    expect(top.map((t) => [t.label, t.units, t.revenue])).toEqual([
      ['BPC-157', 5, 4000],
      ['Tirzepatide · 10mg', 2, 1000],
    ]);
  });
});
