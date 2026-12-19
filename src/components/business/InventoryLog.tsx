// Inventory activity log (Module 13): who changed which stock, from what to what, and when.
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { errorText, fetchInventoryLog, type AdjustmentEntry } from '../../lib/business/businessApi';
import { manilaDateTime, num, signed, skuLabel } from './format';
import { EmptyState, ErrorBanner, LoadingBlock } from './ui';
import { buttonCls } from './styles';

const PAGE = 50;

export function InventoryLog() {
  const [entries, setEntries] = useState<AdjustmentEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [isLoading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (at: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchInventoryLog(at, PAGE);
      setEntries(res.entries);
      setTotal(res.total);
      setOffset(at);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  if (isLoading && entries.length === 0) return <LoadingBlock label="Loading activity…" />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-gray-600">{num(total)} stock change{total === 1 ? '' : 's'} recorded</p>
        <button type="button" className={buttonCls.secondary} onClick={() => load(offset)} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden /> Refresh
        </button>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => load(offset)} />}
      {entries.length === 0 ? (
        <EmptyState title="No stock changes yet" message="Changes saved in the stock editor will appear here." />
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th className="py-2 pl-4 font-semibold sm:pl-0">Date (Manila)</th>
                <th className="py-2 font-semibold">Product</th>
                <th className="py-2 font-semibold">Type</th>
                <th className="py-2 text-right font-semibold">Before</th>
                <th className="py-2 text-right font-semibold">After</th>
                <th className="py-2 text-right font-semibold">Change</th>
                <th className="py-2 pl-3 font-semibold">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {entries.map((e) => (
                <tr key={e.id} className="text-gray-800">
                  <td className="whitespace-nowrap py-2 pl-4 tabular-nums sm:pl-0">{manilaDateTime(e.created_at)}</td>
                  <td className="py-2">{skuLabel(e.product_name ?? 'Deleted product', e.variation_name)}</td>
                  <td className="py-2 text-xs text-gray-600">{e.mode === 'add' ? 'Received' : 'Count set'}</td>
                  <td className="py-2 text-right tabular-nums">{num(e.previous_quantity)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{num(e.new_quantity)}</td>
                  <td className={`py-2 text-right tabular-nums ${e.delta > 0 ? 'text-emerald-700' : e.delta < 0 ? 'text-rose-700' : ''}`}>{signed(e.delta)}</td>
                  <td className="py-2 pl-3 text-gray-600">{e.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE && (
        <nav className="flex items-center justify-between text-sm text-gray-600" aria-label="Activity pages">
          <span>{offset + 1}–{Math.min(offset + PAGE, total)} of {num(total)}</span>
          <div className="flex gap-2">
            <button type="button" className={buttonCls.secondary} aria-label="Newer" disabled={offset === 0 || isLoading} onClick={() => load(Math.max(0, offset - PAGE))}><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" className={buttonCls.secondary} aria-label="Older" disabled={offset + PAGE >= total || isLoading} onClick={() => load(offset + PAGE)}><ChevronRight className="h-4 w-4" /></button>
          </div>
        </nav>
      )}
    </div>
  );
}

export default InventoryLog;
