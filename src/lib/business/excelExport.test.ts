// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { EMPTY_FILTERS, applyFilters, buildSkus, indexSkus, withinRange } from './salesAnalytics';
import { resolveRange } from './dateRanges';
import { planInventory } from './inventoryPlanning';
import { REPORTS, buildReport, contextFrom, type ReportContext, type ReportKind } from './reportSpecs';
import { buildWorkbook, cellValue, sumOf, totalFormula } from './excelExport';
import { CATEGORIES, PRODUCTS, order } from './testFixtures';

const NOW = new Date('2026-12-15T04:00:00Z');
const skus = buildSkus(PRODUCTS, CATEGORIES);
const index = indexSkus(skus);
const range = resolveRange({ preset: 'custom', customStart: '2026-12-01', customEnd: '2026-12-31' }, NOW);

const orders = [
  order({
    id: 'o1',
    customer_name: '=HYPERLINK("http://evil")',
    customer_phone: '09171234567',
    total_price: 1700,
    discount_applied: 100,
    order_items: [
      { product_id: 'p1', product_name: 'Tirzepatide', variation_id: 'v1', variation_name: '10mg', quantity: 2, price: 500, total: 1000 },
      { product_id: 'p2', product_name: 'BPC-157', variation_id: null, variation_name: null, quantity: 1, price: 800, total: 800 },
    ],
  }),
  order({ id: 'o2', order_number: 'PA-0002', created_at: '2026-12-02T03:00:00Z', order_status: 'cancelled' }),
];

function context(): ReportContext {
  const scoped = applyFilters(orders, EMPTY_FILTERS, index);
  return {
    allOrders: orders,
    inRange: withinRange(scoped, range),
    range,
    skus,
    index,
    sellers: [],
    plan: planInventory(orders, skus, index, {}, NOW),
    now: NOW,
    filterSummary: [],
  };
}

const sheetNames = (kind: ReportKind) => buildReport(kind, context()).sheets.map((s) => s.name);

describe('report specs', () => {
  it('complete transactions has every required sheet', () => {
    expect(sheetNames('transactions')).toEqual([
      'Report Info',
      'Orders',
      'Order Items',
      'Sales Summary',
      'Product Sales',
      'Seller Performance',
      'Inventory',
    ]);
  });

  it('each report kind builds', () => {
    for (const kind of Object.keys(REPORTS) as ReportKind[]) {
      const r = buildReport(kind, context());
      expect(r.fileName).toMatch(/^pepper-ani-.*\.xlsx$/);
      expect(r.sheets.length).toBeGreaterThan(1);
    }
  });

  it('order totals only count non-voided sales and never duplicate multi-product orders', () => {
    const sheet = buildReport('custom', context()).sheets.find((s) => s.name === 'Orders')!;
    expect(sheet.rows).toHaveLength(2);
    const totalCol = sheet.columns.findIndex((c) => c.header === 'Total Amount');
    expect(sumOf(sheet, totalCol)).toBe(1850); // 1700 + 150 shipping; cancelled order excluded
    expect(totalFormula(sheet, totalCol, 3)).toBe('SUMIFS(M2:M3,Q2:Q3,"Counted")');
  });

  it('order items keep stable ids and historical prices', () => {
    const items = buildReport('custom', context()).sheets.find((s) => s.name === 'Order Items')!;
    expect(items.rows.map((r) => r[0])).toEqual(['o1:0', 'o1:1', 'o2:0']);
    expect(items.rows[1][8]).toBe(800);
  });
});

describe('contextFrom', () => {
  it('applies the selected period and filters to fresh data', () => {
    const ctx = contextFrom({
      orders,
      products: PRODUCTS,
      categories: CATEGORIES,
      sellers: [],
      selection: { preset: 'custom', customStart: '2026-12-02', customEnd: '2026-12-02' },
      filters: { ...EMPTY_FILTERS, orderStatus: 'cancelled' },
      filterSummary: ['Order status: cancelled'],
      now: NOW,
    });
    expect(ctx.inRange.map((s) => s.order.id)).toEqual(['o2']);
    expect(ctx.plan.rows.length).toBe(skus.length);
  });
});

describe('cell values', () => {
  it('neutralizes formulas but keeps phone numbers intact', () => {
    expect(cellValue('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(cellValue('+63 917 123 4567')).toBe('+63 917 123 4567');
    expect(cellValue('09171234567')).toBe('09171234567');
    expect(cellValue(Number.NaN)).toBeNull();
  });
});

describe('workbook', () => {
  it('writes a readable xlsx with formats, text ids and totals', async () => {
    const wb = await buildWorkbook(buildReport('custom', context()));
    const buffer = await wb.xlsx.writeBuffer();
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(buffer as ArrayBuffer);

    const ws = back.getWorksheet('Orders')!;
    expect(ws.getRow(1).getCell(1).value).toBe('Order ID');
    expect(ws.getCell('D2').value).toBe('\'=HYPERLINK("http://evil")'); // formula injection neutralized
    expect(ws.getCell('F2').value).toBe('09171234567'); // phone stays text with leading zero
    expect(ws.getCell('F2').numFmt).toBe('@');
    expect(ws.getCell('M2').numFmt).toBe('"₱"#,##0.00');
    expect(ws.getCell('C2').value).toBeInstanceOf(Date);
    const totals = ws.getCell('M4').value as { formula: string; result: number };
    expect(totals.formula).toContain('SUMIFS');
    expect(totals.result).toBe(1850);
    expect(ws.getColumn(5).width).toBe(48);
  });
});
