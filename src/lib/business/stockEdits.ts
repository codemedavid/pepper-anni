// Bulk stock editing model (Module 13). Pure: the component keeps a map of drafts, this module validates
// them and turns them into the change set the server applies atomically.
//
// Concurrency contract with the `bsuite_bulk_update_stock` RPC:
//   mode 'add' -> server does stock = stock + value (always safe while customers' orders deduct stock)
//   mode 'set' -> server sets an absolute count ONLY if stock still equals `expected` (the value the admin
//                 saw when they started editing the row, kept in the draft so background refreshes can't
//                 silently move it); otherwise the row is reported as a conflict and nothing is saved.
import type { Sku } from './salesAnalytics';

export type AdjustMode = 'set' | 'add';

export interface StockDraft {
  mode: AdjustMode;
  /** Raw text from the input so the admin can type freely; validated on every render. */
  raw: string;
  /** Stock shown when the admin started editing this row (the concurrency check for 'set'). */
  baseline?: number;
}

export interface StockChange {
  key: string;
  productId: string;
  variationId: string | null;
  mode: AdjustMode;
  value: number;
  expected: number;
  newStock: number;
}

export const MAX_STOCK = 1_000_000;

export type DraftResult =
  | { status: 'unchanged' }
  | { status: 'invalid'; error: string }
  | { status: 'valid'; value: number; newStock: number };

export function evaluateDraft(draft: StockDraft | undefined, currentStock: number): DraftResult {
  if (!draft) return { status: 'unchanged' };
  const text = draft.raw.trim();
  if (text === '') return { status: 'unchanged' };
  if (!/^-?\d+$/.test(text)) return { status: 'invalid', error: 'Enter a whole number' };
  const value = Number(text);
  if (draft.mode === 'set') {
    if (value < 0) return { status: 'invalid', error: 'Stock cannot be negative' };
    if (value > MAX_STOCK) return { status: 'invalid', error: `Maximum is ${MAX_STOCK.toLocaleString()}` };
    if (value === currentStock) return { status: 'unchanged' };
    return { status: 'valid', value, newStock: value };
  }
  if (value < 0) return { status: 'invalid', error: 'To remove stock, switch to "Set" and enter the new count' };
  if (value === 0) return { status: 'unchanged' };
  if (currentStock + value > MAX_STOCK) return { status: 'invalid', error: `Maximum is ${MAX_STOCK.toLocaleString()}` };
  return { status: 'valid', value, newStock: currentStock + value };
}

export interface ChangeSet {
  changes: StockChange[];
  errors: Record<string, string>;
}

export function buildChangeSet(drafts: Record<string, StockDraft>, skusByKey: Map<string, Sku>): ChangeSet {
  const changes: StockChange[] = [];
  const errors: Record<string, string> = {};
  for (const [key, draft] of Object.entries(drafts)) {
    const sku = skusByKey.get(key);
    if (!sku || sku.archived) continue;
    const r = evaluateDraft(draft, sku.stock);
    const expected = draft.baseline ?? sku.stock;
    if (r.status === 'invalid') errors[key] = r.error;
    if (r.status !== 'valid') continue;
    changes.push({
      key,
      productId: sku.productId,
      variationId: sku.variationId,
      mode: draft.mode,
      value: r.value,
      expected,
      newStock: r.newStock,
    });
  }
  return { changes, errors };
}

export type StockStatus = 'out' | 'low' | 'ok';

export function stockStatus(stock: number, lowThreshold: number): StockStatus {
  if (stock <= 0) return 'out';
  if (stock <= lowThreshold) return 'low';
  return 'ok';
}
