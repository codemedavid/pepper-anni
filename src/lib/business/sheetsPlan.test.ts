import { describe, expect, it } from 'vitest';
import { a1, columnLetter, groupRowsForDeletion, planUpsert } from '../../../supabase/functions/_shared/sheetsPlan';

describe('sheets helpers', () => {
  it('converts column numbers to letters', () => {
    expect(columnLetter(1)).toBe('A');
    expect(columnLetter(20)).toBe('T');
    expect(columnLetter(26)).toBe('Z');
    expect(columnLetter(27)).toBe('AA');
  });

  it('quotes sheet titles in A1 ranges', () => {
    expect(a1('Order Items', 'A2:B')).toBe("'Order Items'!A2:B");
    expect(a1("Bob's", 'A1')).toBe("'Bob''s'!A1");
  });

  it('groups rows into bottom-up contiguous runs and never deletes the header', () => {
    expect(groupRowsForDeletion([3, 4, 5, 9, 1, 4])).toEqual([
      { start: 9, end: 9 },
      { start: 3, end: 5 },
    ]);
  });
});

describe('planUpsert', () => {
  const row = (key: string, v = key) => ({ key, values: [key, v] });

  it('appends new ids and updates existing ones in place', () => {
    const plan = planUpsert(['o1', 'o2'], ['o1', 'o2'], new Set(['o2', 'o3']), [row('o2', 'new'), row('o3')]);
    expect(plan.deleteRows).toEqual([]);
    expect(plan.updates).toEqual([{ row: 3, values: ['o2', 'new'] }]);
    expect(plan.appends).toEqual([['o3', 'o3']]);
  });

  it('removes duplicate rows for the same id and shifts later updates', () => {
    const plan = planUpsert(['o1', 'o1', 'o2'], ['o1', 'o1', 'o2'], new Set(['o1', 'o2']), [row('o1'), row('o2')]);
    expect(plan.deleteRows).toEqual([3]);
    expect(plan.updates).toEqual([
      { row: 2, values: ['o1', 'o1'] },
      { row: 3, values: ['o2', 'o2'] }, // was row 4, one row above it is deleted
    ]);
    expect(plan.appends).toEqual([]);
  });

  it('deletes rows of orders that no longer exist and removed line items', () => {
    const keys = ['o1:0', 'o1:1', 'o2:0', 'o3:0'];
    const owners = ['o1', 'o1', 'o2', 'o3'];
    // o1 now has a single item; o3 was deleted; o2 is not part of this batch.
    const plan = planUpsert(keys, owners, new Set(['o1', 'o3']), [row('o1:0')]);
    expect([...plan.deleteRows].sort()).toEqual([3, 5]);
    expect(plan.updates).toEqual([{ row: 2, values: ['o1:0', 'o1:0'] }]);
    expect(plan.appends).toEqual([]);
  });

  it('never touches rows outside the batch or rows without an id', () => {
    const plan = planUpsert(['', 'x', 'o9'], ['', 'x', 'o9'], new Set(['o1']), [row('o1')]);
    expect(plan.deleteRows).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.appends).toEqual([['o1', 'o1']]);
  });

  it('is idempotent: re-running the same batch produces no appends', () => {
    const plan = planUpsert(['o1'], ['o1'], new Set(['o1']), [row('o1')]);
    expect(plan.appends).toEqual([]);
    expect(plan.updates).toHaveLength(1);
  });
});
