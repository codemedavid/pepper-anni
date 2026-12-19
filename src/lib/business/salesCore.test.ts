import { describe, it, expect } from 'vitest';
import {
  normalizeOrder,
  isVoided,
  sanitizeCell,
  manilaDayKey,
  formatManilaDateTime,
  parseManilaDay,
  orderSheetRow,
  orderItemSheetRows,
  dailySummary,
  productSummary,
  ORDER_SHEET_HEADERS,
  ORDER_ITEM_SHEET_HEADERS,
} from '../../../supabase/functions/_shared/salesCore';
import {
  resolveRange,
  comparisonPeriods,
  buildBuckets,
  formatRange,
  previousRange,
  growthBaseline,
  fitGranularity,
} from './dateRanges';
import { rawOrder } from './testFixtures';

describe('normalizeOrder', () => {
  it('derives subtotal and total from the stored money model and keeps historical line prices', () => {
    const o = normalizeOrder(
      rawOrder({
        total_price: '1800.00', // subtotal 2000 - discount 200
        discount_applied: '200.00',
        shipping_fee: '150.00',
        order_items: [
          { product_id: 'p1', product_name: 'Tirzepatide', variation_id: 'v1', variation_name: '10mg', quantity: 2, price: 600, total: 1200 },
          { product_id: 'p2', product_name: 'BPC-157', variation_id: null, variation_name: null, quantity: 1, price: '800' },
        ],
      }),
    );
    expect(o.subtotal).toBe(2000);
    expect(o.discount).toBe(200);
    expect(o.total).toBe(1950);
    expect(o.items).toHaveLength(2);
    expect(o.items[0]).toMatchObject({ id: 'o1:0', unitPrice: 600, lineTotal: 1200 });
    expect(o.items[1]).toMatchObject({ id: 'o1:1', unitPrice: 800, lineTotal: 800, variationId: null });
  });

  it('composes the complete address and tolerates garbage input', () => {
    const o = normalizeOrder(rawOrder({ shipping_barangay: 'Brgy 1', shipping_city: 'Makati', shipping_country: null }));
    expect(o.address).toBe('123 Main St, Brgy 1, Makati, Metro Manila, 1200');
    const junk = normalizeOrder(null);
    expect(junk.items).toEqual([]);
    expect(junk.total).toBe(0);
    expect(junk.orderStatus).toBe('new');
  });
});

describe('isVoided', () => {
  it('voids cancelled and refunded orders only', () => {
    expect(isVoided({ orderStatus: 'cancelled', paymentStatus: 'pending' })).toBe(true);
    expect(isVoided({ orderStatus: 'delivered', paymentStatus: 'refunded' })).toBe(true);
    expect(isVoided({ orderStatus: 'new', paymentStatus: 'pending' })).toBe(false);
    expect(isVoided({ orderStatus: 'delivered', paymentStatus: 'paid' })).toBe(false);
  });
});

describe('sanitizeCell (formula injection)', () => {
  it('prefixes formula-like text with an apostrophe', () => {
    expect(sanitizeCell('=HYPERLINK("http://evil","x")')).toBe(`'=HYPERLINK("http://evil","x")`);
    expect(sanitizeCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeCell('-2+3')).toBe("'-2+3"); // evaluates as a formula when typed into a cell
    expect(sanitizeCell('-cmd|x')).toBe("'-cmd|x");
    expect(sanitizeCell('\t=1')).toBe("'\t=1");
  });

  it('keeps phone numbers and normal text untouched', () => {
    expect(sanitizeCell('+63 917 123 4567')).toBe('+63 917 123 4567');
    expect(sanitizeCell('09171234567')).toBe('09171234567');
    expect(sanitizeCell('Juan dela Cruz')).toBe('Juan dela Cruz');
  });
});

describe('Manila time', () => {
  it('buckets by the Manila calendar day, not UTC', () => {
    // 2026-12-01 17:30 UTC = 2026-12-02 01:30 Manila
    expect(manilaDayKey('2026-12-01T17:30:00Z')).toBe('2026-12-02');
    expect(formatManilaDateTime('2026-12-01T17:30:00Z')).toBe('2026-12-02 01:30');
  });

  it('parses and validates YYYY-MM-DD', () => {
    expect(parseManilaDay('2026-12-02')?.toISOString()).toBe('2026-12-01T16:00:00.000Z');
    expect(parseManilaDay('2026-02-31')).toBeNull();
    expect(parseManilaDay('nope')).toBeNull();
  });
});

describe('resolveRange', () => {
  // Thursday 2026-12-17 10:00 Manila
  const now = new Date('2026-12-17T02:00:00Z');

  it('resolves day presets in Manila time', () => {
    const today = resolveRange({ preset: 'today' }, now);
    expect(today.start.toISOString()).toBe('2026-12-16T16:00:00.000Z');
    expect(today.end.toISOString()).toBe('2026-12-17T16:00:00.000Z');
    const y = resolveRange({ preset: 'yesterday' }, now);
    expect(y.start.toISOString()).toBe('2026-12-15T16:00:00.000Z');
  });

  it('starts weeks on Monday', () => {
    const w = resolveRange({ preset: 'this_week' }, now);
    expect(manilaDayKey(w.start)).toBe('2026-12-14');
    const lw = resolveRange({ preset: 'last_week' }, now);
    expect(manilaDayKey(lw.start)).toBe('2026-12-07');
    expect(lw.end.getTime()).toBe(w.start.getTime());
  });

  it('handles month and year boundaries', () => {
    const jan = new Date('2027-01-05T02:00:00Z');
    const lm = resolveRange({ preset: 'last_month' }, jan);
    expect(manilaDayKey(lm.start)).toBe('2026-12-01');
    expect(manilaDayKey(lm.end)).toBe('2027-01-01');
    const ty = resolveRange({ preset: 'this_year' }, now);
    expect(manilaDayKey(ty.start)).toBe('2026-01-01');
  });

  it('treats custom end dates as inclusive and swaps reversed input', () => {
    const r = resolveRange({ preset: 'custom', customStart: '2026-12-10', customEnd: '2026-12-01' }, now);
    expect(manilaDayKey(r.start)).toBe('2026-12-01');
    expect(manilaDayKey(r.end)).toBe('2026-12-11');
    expect(formatRange(r)).toBe('Dec 1 – Dec 10, 2026');
  });

  it('builds an equally long previous range', () => {
    const r = resolveRange({ preset: 'last_week' }, now);
    const p = previousRange(r);
    expect(manilaDayKey(p.start)).toBe('2026-11-30');
    expect(p.end.getTime()).toBe(r.start.getTime());
  });
});

describe('comparisonPeriods', () => {
  const now = new Date('2026-12-17T02:00:00Z'); // Thursday 10:00 Manila
  it('compares like-for-like when to-date is on', () => {
    const c = comparisonPeriods('week', now, true);
    expect(c.current.end.getTime()).toBe(now.getTime());
    const elapsed = c.current.end.getTime() - c.current.start.getTime();
    expect(c.previous.end.getTime() - c.previous.start.getTime()).toBe(elapsed);
  });
  it('compares full calendar periods when to-date is off', () => {
    const c = comparisonPeriods('month', now, false);
    expect(manilaDayKey(c.previous.start)).toBe('2026-11-01');
    expect(manilaDayKey(c.previous.end)).toBe('2026-12-01');
  });
});

describe('buildBuckets', () => {
  it('produces contiguous Manila buckets', () => {
    const r = resolveRange({ preset: 'custom', customStart: '2026-11-28', customEnd: '2026-12-02' }, new Date());
    expect(buildBuckets(r, 'day').map((b) => b.key)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(buildBuckets(r, 'month').map((b) => b.label)).toEqual(['Nov 2026', 'Dec 2026']);
    expect(buildBuckets(r, 'week')[0].key).toBe('2026-11-23'); // Monday
  });
});

describe('sheet rows', () => {
  it('emit one value per header and sanitize customer text', () => {
    const o = normalizeOrder(rawOrder({ customer_name: '=cmd()' }));
    const row = orderSheetRow(o, null);
    expect(row).toHaveLength(ORDER_SHEET_HEADERS.length);
    expect(row[3]).toBe("'=cmd()");
    expect(row[17]).toBe('Unattributed');
    const items = orderItemSheetRows(o, 'Ana');
    expect(items[0]).toHaveLength(ORDER_ITEM_SHEET_HEADERS.length);
    expect(items[0][0]).toBe('o1:0');
  });
});

describe('summaries', () => {
  it('daily summary excludes voided orders from revenue but counts them', () => {
    const orders = [
      normalizeOrder(rawOrder({ id: 'a', created_at: '2026-12-01T02:00:00Z' })),
      normalizeOrder(rawOrder({ id: 'b', created_at: '2026-12-01T03:00:00Z', order_status: 'cancelled' })),
    ];
    const [day] = dailySummary(orders);
    expect(day).toMatchObject({ day: '2026-12-01', orders: 1, voided: 1, revenue: 1150 });
  });

  it('product summary aggregates per variant without double counting orders', () => {
    const orders = [
      normalizeOrder(
        rawOrder({
          id: 'a',
          order_items: [
            { product_id: 'p1', product_name: 'Tirz', variation_id: 'v1', variation_name: '10mg', quantity: 1, price: 500, total: 500 },
            { product_id: 'p1', product_name: 'Tirz', variation_id: 'v1', variation_name: '10mg', quantity: 2, price: 500, total: 1000 },
          ],
        }),
      ),
    ];
    const [row] = productSummary(orders);
    expect(row).toMatchObject({ units: 3, revenue: 1500, orders: 1, share: 1 });
  });
});

describe('growthBaseline', () => {
  // Wed 2026-12-16 10:00 Manila
  const now = new Date('2026-12-16T02:00:00Z');
  const day = (d: Date) => manilaDayKey(d);

  it('compares this month to date with the same days of last month', () => {
    const g = growthBaseline({ preset: 'this_month' }, now);
    expect(day(g.current.start)).toBe('2026-12-01');
    expect(g.current.end.getTime()).toBe(now.getTime());
    expect(day(g.previous!.start)).toBe('2026-11-01');
    expect(g.previous!.end.getTime() - g.previous!.start.getTime()).toBe(g.current.end.getTime() - g.current.start.getTime());
  });

  it('compares today with yesterday at the same time', () => {
    const g = growthBaseline({ preset: 'today' }, now);
    expect(g.previous!.end.getTime()).toBe(now.getTime() - 86_400_000);
    expect(g.label).toContain('yesterday');
  });

  it('compares last month with the full calendar month before', () => {
    const g = growthBaseline({ preset: 'last_month' }, now);
    expect(day(g.current.start)).toBe('2026-11-01');
    expect(day(g.previous!.start)).toBe('2026-10-01');
    expect(day(g.previous!.end)).toBe('2026-11-01');
  });

  it('has no baseline for all time', () => {
    expect(growthBaseline({ preset: 'all_time' }, now).previous).toBeNull();
  });

  it('compares a custom range with an equally long previous period', () => {
    const g = growthBaseline({ preset: 'custom', customStart: '2026-12-01', customEnd: '2026-12-07' }, now);
    expect(day(g.previous!.start)).toBe('2026-11-24');
    expect(g.label).toBe('vs previous 7 days');
  });
});

describe('bucket limits', () => {
  it('coarsens instead of dropping the most recent periods', () => {
    const range = { start: new Date('2020-01-01T00:00:00+08:00'), end: new Date('2026-12-17T12:00:00+08:00') };
    expect(fitGranularity(range, 'day')).toBe('week');
    const buckets = buildBuckets(range, 'day');
    expect(buckets.length).toBeLessThanOrEqual(2000);
    expect(buckets[buckets.length - 1].end.getTime()).toBeGreaterThanOrEqual(range.end.getTime());
  });

  it('keeps the requested granularity when it fits', () => {
    const range = { start: new Date('2026-12-01T00:00:00+08:00'), end: new Date('2026-12-17T00:00:00+08:00') };
    expect(fitGranularity(range, 'day')).toBe('day');
    expect(buildBuckets(range, 'day')).toHaveLength(16);
  });
});
