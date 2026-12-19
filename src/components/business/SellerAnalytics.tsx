// Seller Analytics (Module 7): performance, rankings, history vs the previous period, and seller management.
// Historical orders are never auto-assigned: they stay "Unattributed" until an admin assigns them in
// Sales Records.
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Download, Plus, UserX } from 'lucide-react';
import AreaChart from '../charts/AreaChart';
import HBarList from '../charts/HBarList';
import { autoGranularity } from '../../lib/business/dateRanges';
import { errorText, saveSeller } from '../../lib/business/businessApi';
import {
  UNATTRIBUTED_ID,
  compareMetric,
  salesSeries,
  sellerPerformance,
  type ScopedOrder,
  type Seller,
  type SellerRow,
} from '../../lib/business/salesAnalytics';
import { useBusinessData } from './BusinessDataContext';
import { num, peso, pesoCompact, pct } from './format';
import { useReportExport } from './useReportExport';
import { EmptyState, ErrorBanner, Notice, Panel, TrendBadge } from './ui';
import { buttonCls, inputCls } from './styles';

const ofSeller = (rows: ScopedOrder[], key: string) =>
  rows.filter((s) => (key === UNATTRIBUTED_ID ? s.order.sellerId === null : s.order.sellerId === key));

function SellerTable({ rows, previous, selected, onSelect }: {
  rows: SellerRow[];
  previous: Map<string, SellerRow> | null;
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-600">
          <tr>
            <th className="py-2 pl-4 font-semibold sm:pl-0">#</th>
            <th className="py-2 font-semibold">Seller</th>
            <th className="py-2 text-right font-semibold">Orders</th>
            <th className="py-2 text-right font-semibold">Qty sold</th>
            <th className="py-2 text-right font-semibold">Revenue</th>
            <th className="py-2 text-right font-semibold">AOV</th>
            <th className="py-2 text-right font-semibold">Share</th>
            <th className="py-2 text-right font-semibold">vs previous</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r) => {
            const isUnattributed = r.key === UNATTRIBUTED_ID;
            const prev = previous?.get(r.key);
            return (
              <tr
                key={r.key}
                onClick={() => onSelect(r.key)}
                className={`cursor-pointer ${selected === r.key ? 'bg-brand-50/60' : 'hover:bg-gray-50'} ${isUnattributed ? 'border-t-2 border-dashed border-gray-200 italic text-gray-600' : 'text-gray-800'}`}
              >
                <td className="py-2 pl-4 font-bold text-gray-600 sm:pl-0">{r.rank ?? '—'}</td>
                <td className="py-2 font-medium">
                  {r.name}
                  {!r.active && !isUnattributed && <span className="ml-1 text-xs text-gray-600">(inactive)</span>}
                </td>
                <td className="py-2 text-right tabular-nums">{num(r.orders)}</td>
                <td className="py-2 text-right tabular-nums">{num(r.units)}</td>
                <td className="py-2 text-right font-semibold tabular-nums">{peso(r.revenue)}</td>
                <td className="py-2 text-right tabular-nums">{peso(r.avgOrderValue)}</td>
                <td className="py-2 text-right tabular-nums">{pct(r.share)}</td>
                <td className="py-2 text-right">{previous ? <TrendBadge comparison={compareMetric(r.revenue, prev?.revenue ?? 0)} /> : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SellerHistory({ sellerKey, name }: { sellerKey: string; name: string }) {
  const { inRange, previous, range, baseline } = useBusinessData();
  const g = autoGranularity(range);
  const { current, prior } = useMemo(() => {
    const cur = salesSeries(ofSeller(inRange, sellerKey), range, g);
    const prev = previous && baseline.previous ? salesSeries(ofSeller(previous, sellerKey), baseline.previous, g) : null;
    return {
      current: cur.map((p) => ({ label: p.label, value: p.revenue })),
      prior: prev?.map((p, i) => ({ label: cur[i]?.label ?? p.label, value: p.revenue })),
    };
  }, [inRange, previous, range, baseline, sellerKey, g]);
  const hasData = current.some((p) => p.value > 0) || (prior ?? []).some((p) => p.value > 0);
  return (
    <Panel title={`${name}: revenue history`} subtitle={prior ? `Dashed line: ${baseline.label.replace(/^vs /, '')}` : undefined}>
      {hasData ? (
        <AreaChart data={current} comparison={prior} color="#334155" valueFormatter={pesoCompact} ariaLabel={`Revenue history for ${name}`} />
      ) : (
        <EmptyState title="No sales for this seller in either period" />
      )}
    </Panel>
  );
}

function SellerManager({ sellers, onSaved }: { sellers: Seller[]; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  const save = async (seller: { id?: string; name: string; code?: string; active?: boolean }, ok: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await saveSeller(seller);
      setMessage({ tone: 'success', text: ok });
      await onSaved();
      return true;
    } catch (e) {
      setMessage({ tone: 'warning', text: errorText(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (await save({ name: name.trim(), code: code.trim() || undefined }, `Seller "${name.trim()}" added.`)) {
      setName('');
      setCode('');
    }
  };

  return (
    <Panel title="Manage sellers" subtitle="Assign sellers to orders from Sales Records. Deactivated sellers keep their history.">
      <form onSubmit={handleAdd} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 sm:max-w-xs">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Name</span>
          <input className={inputCls} value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} placeholder="e.g. Maria Santos" />
        </label>
        <label className="flex w-32 flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Code (optional)</span>
          <input className={inputCls} value={code} maxLength={20} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="MARIA" />
        </label>
        <button type="submit" className={buttonCls.primary} disabled={busy || !name.trim()}>
          <Plus className="h-4 w-4" aria-hidden /> Add seller
        </button>
      </form>
      {message && <div className="mb-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
      {sellers.length === 0 ? (
        <EmptyState title="No sellers yet" message="Add your sellers above, then assign them to orders in Sales Records." />
      ) : (
        <ul className="divide-y divide-gray-100">
          {sellers.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className={s.active ? 'font-medium text-gray-800' : 'text-gray-600'}>
                {s.name}
                {s.code && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] text-gray-600">{s.code}</span>}
              </span>
              <button
                type="button"
                className={buttonCls.secondary}
                disabled={busy}
                onClick={() => save({ id: s.id, name: s.name, code: s.code ?? undefined, active: !s.active }, `${s.name} ${s.active ? 'deactivated' : 'reactivated'}.`)}
              >
                {s.active ? <><UserX className="h-4 w-4" aria-hidden /> Deactivate</> : 'Reactivate'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function SellerAnalytics() {
  const { inRange, previous, catalog, reload } = useBusinessData();
  const [selected, setSelected] = useState<string>('');
  const exporter = useReportExport();
  const { rows, prevMap } = useMemo(() => {
    const cur = sellerPerformance(inRange, catalog.sellers);
    const prev = previous ? sellerPerformance(previous, catalog.sellers) : null;
    const map = prev ? new Map([...prev.sellers, prev.unattributed].map((r) => [r.key, r])) : null;
    return { rows: [...cur.sellers, cur.unattributed], prevMap: map };
  }, [inRange, previous, catalog.sellers]);
  const unattributed = rows[rows.length - 1];
  const selectedRow = rows.find((r) => r.key === selected) ?? rows.find((r) => r.orders > 0) ?? rows[0];

  return (
    <div className="space-y-4">
      {unattributed.orders > 0 && (
        <Notice tone="warning">
          {num(unattributed.orders)} order{unattributed.orders === 1 ? '' : 's'} ({peso(unattributed.revenue)}) in this period have no seller.
          They are shown separately and never assigned automatically. Assign them in Sales Records.
        </Notice>
      )}
      <Panel
        title="Seller performance"
        subtitle="Ranked by revenue · click a seller to see their history"
        actions={
          <button type="button" className={buttonCls.secondary} disabled={exporter.busy !== null} onClick={() => exporter.run('sellers')}>
            <Download className="h-4 w-4" aria-hidden />
            {exporter.busy ? 'Preparing…' : 'Export .xlsx'}
          </button>
        }
      >
        {exporter.error && <div className="mb-3"><ErrorBanner message={exporter.error} /></div>}
        <SellerTable rows={rows} previous={prevMap} selected={selectedRow?.key ?? ''} onSelect={setSelected} />
      </Panel>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Revenue by seller">
          <HBarList
            data={rows.filter((r) => r.revenue > 0).map((r) => ({ label: r.name, value: r.revenue, sublabel: `${num(r.orders)} orders · AOV ${peso(r.avgOrderValue)}` }))}
            color="#d6457e"
            valueFormatter={pesoCompact}
            emptyMessage="No seller sales in this period"
          />
        </Panel>
        {selectedRow && <SellerHistory sellerKey={selectedRow.key} name={selectedRow.name} />}
      </div>
      <SellerManager sellers={catalog.sellers} onSaved={reload} />
    </div>
  );
}

export default SellerAnalytics;
