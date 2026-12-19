// Pure planning for the Google Sheets sync (shared by the edge function and unit tests).
//
// Every synced row is identified by a STABLE id in column A (Order ID / Order Item ID). For the orders being
// synced, the planner:
//   - updates the first existing row for each id in place,
//   - deletes duplicate rows and rows that no longer exist (removed line items, deleted orders),
//   - appends rows for ids not yet in the sheet.
// Rows that belong to orders outside the current batch, and rows without an id, are never touched, so
// manual notes or sorting in the sheet do not cause duplicates.

export type SheetCell = string | number;

export const SHEET_TITLES = {
  orders: 'Orders',
  items: 'Order Items',
  daily: 'Daily Sales Summary',
  products: 'Product Sales Summary',
} as const;

/** A1 notation with a safely quoted sheet title. */
export const a1 = (title: string, range: string): string => `'${title.replace(/'/g, "''")}'!${range}`;

/** 1 -> A, 26 -> Z, 27 -> AA */
export function columnLetter(n: number): string {
  let s = '';
  let x = Math.max(1, Math.floor(n));
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

/** Groups 1-based rows (header row 1 is never deleted) into contiguous runs, bottom-most run first. */
export function groupRowsForDeletion(rows: number[]): { start: number; end: number }[] {
  const sorted = [...new Set(rows)].filter((r) => Number.isInteger(r) && r > 1).sort((a, b) => b - a);
  const runs: { start: number; end: number }[] = [];
  for (const r of sorted) {
    const last = runs[runs.length - 1];
    if (last && r === last.start - 1) runs[runs.length - 1] = { start: r, end: last.end };
    else runs.push({ start: r, end: r });
  }
  return runs;
}

export interface DesiredRow {
  key: string;
  values: SheetCell[];
}

export interface UpsertPlan {
  /** 1-based rows to delete (as they are BEFORE any change). */
  deleteRows: number[];
  /** 1-based rows to overwrite, already adjusted for the deletions above. */
  updates: { row: number; values: SheetCell[] }[];
  appends: SheetCell[][];
}

/**
 * @param existingKeys   column A from row 2 down (index i is sheet row i + 2)
 * @param existingOwners owner (order id) per existing row; for the Orders sheet pass existingKeys
 * @param ownersInScope  orders being synced in this batch (their rows are fully reconciled)
 * @param desired        rows that must exist after the sync (one per key)
 */
export function planUpsert(
  existingKeys: string[],
  existingOwners: string[],
  ownersInScope: Set<string>,
  desired: DesiredRow[],
): UpsertPlan {
  const want = new Map(desired.map((d) => [d.key, d]));
  const seen = new Set<string>();
  const deleteRows: number[] = [];
  const keep: { row: number; key: string }[] = [];

  existingKeys.forEach((rawKey, i) => {
    const key = (rawKey ?? '').trim();
    const owner = (existingOwners[i] ?? '').trim();
    const row = i + 2;
    if (!key || !ownersInScope.has(owner)) return;
    if (want.has(key) && !seen.has(key)) {
      seen.add(key);
      keep.push({ row, key });
    } else {
      deleteRows.push(row); // duplicate, or no longer exists
    }
  });

  const deletedSorted = [...deleteRows].sort((a, b) => a - b);
  const shift = (row: number) => row - deletedSorted.filter((d) => d < row).length;

  return {
    deleteRows,
    updates: keep.map(({ row, key }) => ({ row: shift(row), values: want.get(key)!.values })),
    appends: desired.filter((d) => !seen.has(d.key)).map((d) => d.values),
  };
}
