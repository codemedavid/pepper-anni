// Writes ReportSpecs to real .xlsx files with exceljs (loaded on demand, so it never weighs on the
// storefront or the dashboard's first paint).
//
// - Headers: bold, brand fill, frozen, auto-filter.
// - Formats: peso currency, thousands separators, percentages, Manila date/times.
// - IDs and phone numbers are stored as TEXT (format "@") so leading zeros and "+63" survive.
// - Every text cell goes through sanitizeCell (formula-injection guard).
// - Totals use real SUM / SUMIFS formulas with the computed result cached, so they show instantly
//   and stay correct if someone edits a row.
import type { Workbook, Worksheet } from 'exceljs';
import { sanitizeCell } from '../../../supabase/functions/_shared/salesCore';
import type { Cell, ColumnSpec, ColumnType, ReportSpec, SheetSpec } from './reportSpecs';

const NUM_FMT: Record<ColumnType, string> = {
  text: '@',
  id: '@',
  money: '"₱"#,##0.00',
  int: '#,##0',
  decimal: '#,##0.0',
  pct: '0.0%',
  datetime: 'yyyy-mm-dd hh:mm',
  date: 'yyyy-mm-dd',
};

const HEADER_FILL = 'FFA8285A';
const TOTAL_FILL = 'FFF6E7EE';
const MAX_SHEET_NAME = 31;

export const columnLetter = (n: number): string => {
  let s = '';
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
};

/** Converts a spec cell into the value written to Excel (text sanitized, numbers kept numeric). */
export function cellValue(value: Cell): string | number | Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return sanitizeCell(value);
}

export function sumOf(sheet: SheetSpec, col: number): number {
  const where = sheet.totalsWhere;
  const total = sheet.rows.reduce((s, row) => {
    if (where && row[where.column] !== where.equals) return s;
    const v = row[col];
    return typeof v === 'number' && Number.isFinite(v) ? s + v : s;
  }, 0);
  return Math.round(total * 100) / 100;
}

export function totalFormula(sheet: SheetSpec, col: number, lastRow: number): string {
  const letter = columnLetter(col + 1);
  const range = `${letter}2:${letter}${lastRow}`;
  if (!sheet.totalsWhere) return `SUM(${range})`;
  const whereLetter = columnLetter(sheet.totalsWhere.column + 1);
  return `SUMIFS(${range},${whereLetter}2:${whereLetter}${lastRow},"${sheet.totalsWhere.equals}")`;
}

function styleHeader(ws: Worksheet, columns: ColumnSpec[]): void {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 30;
  columns.forEach((_, i) => {
    header.getCell(i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
}

function addTotals(ws: Worksheet, sheet: SheetSpec): void {
  const lastData = sheet.rows.length + 1;
  const row = ws.addRow([]);
  row.getCell(1).value = sheet.totalsLabel ?? 'Totals';
  sheet.columns.forEach((c, i) => {
    if (!c.total) return;
    const cell = row.getCell(i + 1);
    cell.value = { formula: totalFormula(sheet, i, lastData), result: sumOf(sheet, i) };
    cell.numFmt = NUM_FMT[c.type];
  });
  row.font = { bold: true };
  sheet.columns.forEach((_, i) => {
    row.getCell(i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } };
  });
}

function writeSheet(wb: Workbook, sheet: SheetSpec): void {
  const ws = wb.addWorksheet(sheet.name.slice(0, MAX_SHEET_NAME));
  ws.columns = sheet.columns.map((c) => ({ header: c.header, width: c.width, style: { numFmt: NUM_FMT[c.type] } }));
  for (const row of sheet.rows) ws.addRow(row.map(cellValue));
  styleHeader(ws, sheet.columns);
  if (sheet.rows.length > 0 && sheet.columns.some((c) => c.total)) addTotals(ws, sheet);
}

export async function buildWorkbook(report: ReportSpec): Promise<Workbook> {
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Pepper Ani Admin';
  wb.created = new Date();
  wb.title = report.title;
  report.sheets.forEach((s) => writeSheet(wb, s));
  return wb;
}

export async function downloadReport(report: ReportSpec): Promise<void> {
  const wb = await buildWorkbook(report);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = report.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
