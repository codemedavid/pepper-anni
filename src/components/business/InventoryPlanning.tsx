// Smart inventory planning (Module 8). Every figure is an ESTIMATE from recent real sales; when there
// isn't enough history, a message is shown instead of recommendations.
import { useMemo, useState } from 'react';
import { Download, Info } from 'lucide-react';
import {
  COVERAGE_PRESETS,
  DEFAULT_PLANNING,
  PLAN_STATUS_LABEL,
  planInventory,
  sanitizeSettings,
  type PlanStatus,
  type PlanningSettings,
} from '../../lib/business/inventoryPlanning';
import { useBusinessData } from './BusinessDataContext';
import { dec, num, skuLabel } from './format';
import { useReportExport } from './useReportExport';
import { EmptyState, ErrorBanner, Notice, Segmented } from './ui';
import { buttonCls, inputCls } from './styles';

const STATUS_TONE: Record<PlanStatus, string> = {
  out_of_stock: 'bg-rose-50 text-rose-700 ring-rose-200',
  low_stock: 'bg-amber-50 text-amber-800 ring-amber-200',
  reorder: 'bg-orange-50 text-orange-700 ring-orange-200',
  overstock: 'bg-sky-50 text-sky-700 ring-sky-200',
  no_recent_sales: 'bg-gray-100 text-gray-600 ring-gray-200',
  insufficient_data: 'bg-gray-50 text-gray-600 ring-gray-200',
  healthy: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};

const LOOKBACKS = [30, 60, 90, 180];
type StatusFilter = 'all' | 'attention';
const ATTENTION: PlanStatus[] = ['out_of_stock', 'low_stock', 'reorder', 'overstock'];

export function InventoryPlanning() {
  const { orders, skus, index, now } = useBusinessData();
  const [settings, setSettings] = useState<PlanningSettings>(DEFAULT_PLANNING);
  const [customCoverage, setCustomCoverage] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const exporter = useReportExport(settings);

  const plan = useMemo(() => planInventory(orders, skus, index, settings, now), [orders, skus, index, settings, now]);
  const rows = statusFilter === 'all' ? plan.rows : plan.rows.filter((r) => ATTENTION.includes(r.status));
  const counts = useMemo(() => {
    const c = new Map<PlanStatus, number>();
    plan.rows.forEach((r) => c.set(r.status, (c.get(r.status) ?? 0) + 1));
    return c;
  }, [plan.rows]);

  const update = (patch: Partial<PlanningSettings>) => setSettings((s) => sanitizeSettings({ ...s, ...patch }));
  const isPreset = (COVERAGE_PRESETS as readonly number[]).includes(settings.coverageDays);

  return (
    <div className="space-y-3">
      <Notice>
        <span className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            All demand, days-of-stock and restock figures are <strong>estimates</strong> based on the last {settings.lookbackDays} days of
            real sales (cancelled, refunded and failed-payment orders excluded). Review them before ordering.
          </span>
        </span>
      </Notice>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Cover demand for</span>
          <div className="flex items-center gap-2">
            <Segmented<string>
              ariaLabel="Coverage days"
              value={isPreset ? String(settings.coverageDays) : 'custom'}
              onChange={(v) => (v === 'custom' ? setCustomCoverage(String(settings.coverageDays)) : update({ coverageDays: Number(v) }))}
              options={[...COVERAGE_PRESETS.map((d) => ({ value: String(d), label: `${d} days` })), { value: 'custom', label: 'Custom' }]}
            />
            {(!isPreset || customCoverage !== '') && (
              <input
                type="number"
                min={1}
                max={365}
                aria-label="Custom coverage days"
                className={`${inputCls} w-20`}
                value={customCoverage || settings.coverageDays}
                onChange={(e) => {
                  setCustomCoverage(e.target.value);
                  if (Number(e.target.value) > 0) update({ coverageDays: Number(e.target.value) });
                }}
              />
            )}
          </div>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Based on sales from the last</span>
          <select className={inputCls} value={settings.lookbackDays} onChange={(e) => update({ lookbackDays: Number(e.target.value) })}>
            {LOOKBACKS.map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Low-stock alert at</span>
          <input type="number" min={0} className={`${inputCls} w-24`} value={settings.lowStockThreshold} onChange={(e) => update({ lowStockThreshold: Number(e.target.value) })} />
        </label>
        <Segmented<StatusFilter> ariaLabel="Show" value={statusFilter} onChange={setStatusFilter} options={[{ value: 'all', label: 'All items' }, { value: 'attention', label: 'Needs attention' }]} />
        <button type="button" className={`${buttonCls.secondary} ml-auto`} disabled={exporter.busy !== null} onClick={() => exporter.run('inventory')}>
          <Download className="h-4 w-4" aria-hidden />
          {exporter.busy ? 'Preparing…' : 'Export .xlsx'}
        </button>
      </div>
      {exporter.error && <ErrorBanner message={exporter.error} />}

      <div className="flex flex-wrap gap-2 text-xs">
        {(['out_of_stock', 'low_stock', 'reorder', 'overstock', 'no_recent_sales', 'healthy'] as PlanStatus[]).map((s) => (
          <span key={s} className={`rounded-full px-2.5 py-1 font-semibold ring-1 ring-inset ${STATUS_TONE[s]}`}>
            {PLAN_STATUS_LABEL[s]}: {counts.get(s) ?? 0}
          </span>
        ))}
      </div>

      {!plan.sufficient && plan.message && <Notice tone="warning">{plan.message}</Notice>}

      {rows.length === 0 ? (
        <EmptyState title="Nothing needs attention right now" />
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-600">
              <tr>
                <th className="py-2 pl-4 font-semibold sm:pl-0">Product / variant</th>
                <th className="py-2 text-right font-semibold">Stock</th>
                <th className="py-2 text-right font-semibold">Avg / day</th>
                <th className="py-2 text-right font-semibold">Avg / week</th>
                <th className="py-2 text-right font-semibold">Avg / month</th>
                <th className="py-2 text-right font-semibold">Days of stock</th>
                <th className="py-2 text-right font-semibold">Demand ({settings.coverageDays}d)</th>
                <th className="py-2 text-right font-semibold">Suggested restock</th>
                <th className="py-2 pl-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => (
                <tr key={r.sku.key} className="text-gray-800">
                  <td className="py-2 pl-4 font-medium sm:pl-0">{skuLabel(r.sku.productName, r.sku.variationName)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{num(r.stock)}</td>
                  <td className="py-2 text-right tabular-nums">{dec(r.avgDaily)}</td>
                  <td className="py-2 text-right tabular-nums">{dec(r.avgWeekly)}</td>
                  <td className="py-2 text-right tabular-nums">{dec(r.avgMonthly)}</td>
                  <td className="py-2 text-right tabular-nums">{r.daysOfStock === null ? '—' : `~${dec(r.daysOfStock)}`}</td>
                  <td className="py-2 text-right tabular-nums">{r.forecastDemand === null ? '—' : `~${num(r.forecastDemand)}`}</td>
                  <td className="py-2 text-right font-semibold tabular-nums text-brand-700">{r.suggestedRestock ? `~${num(r.suggestedRestock)}` : r.suggestedRestock === 0 ? '0' : '—'}</td>
                  <td className="py-2 pl-3">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${STATUS_TONE[r.status]}`}>{PLAN_STATUS_LABEL[r.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default InventoryPlanning;
