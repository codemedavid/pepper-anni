// Sales Comparison (Module 4): week vs week, month vs month, year vs year, or any two custom ranges.
// Uses the global filters (product, seller, ...) but its own periods.
import { useMemo, useState } from 'react';
import AreaChart from '../charts/AreaChart';
import { manilaDayKey } from '../../../supabase/functions/_shared/salesCore';
import {
  autoGranularity,
  comparisonPeriods,
  formatRange,
  resolveRange,
  type ComparisonKind,
  type DateRange,
} from '../../lib/business/dateRanges';
import { compareKpis, computeKpis, salesSeries, withinRange, type MetricComparison } from '../../lib/business/salesAnalytics';
import { useBusinessData } from './BusinessDataContext';
import { num, peso, pesoCompact, signed, signedPct } from './format';
import { Notice, Panel, Segmented, TrendBadge } from './ui';
import { inputCls } from './styles';

interface CustomRanges {
  aStart: string;
  aEnd: string;
  bStart: string;
  bEnd: string;
}

function usePeriods(kind: ComparisonKind, toDate: boolean, custom: CustomRanges, now: Date) {
  return useMemo(() => {
    if (kind !== 'custom') return comparisonPeriods(kind, now, toDate);
    const current = resolveRange({ preset: 'custom', customStart: custom.aStart, customEnd: custom.aEnd }, now);
    const previous = resolveRange({ preset: 'custom', customStart: custom.bStart, customEnd: custom.bEnd }, now);
    return { current, previous, currentLabel: `Period A (${formatRange(current)})`, previousLabel: `Period B (${formatRange(previous)})` };
  }, [kind, toDate, custom, now]);
}

function MetricCard({ label, m, format }: { label: string; m: MetricComparison; format: (n: number) => string }) {
  const explanation =
    m.trend === 'new'
      ? 'No sales in the comparison period, so a percentage would be misleading.'
      : m.trend === 'none'
        ? 'No sales in either period.'
        : `${signedPct(m.pct)} change`;
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">{label}</p>
        <TrendBadge comparison={m} />
      </div>
      <p className={`mt-3 text-2xl font-bold tabular-nums ${m.diff > 0 ? 'text-emerald-700' : m.diff < 0 ? 'text-rose-700' : 'text-gray-900'}`}>
        {signed(m.diff, format)}
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-gray-600">Current</dt><dd className="font-semibold tabular-nums text-gray-900">{format(m.current)}</dd></div>
        <div><dt className="text-gray-600">Compared with</dt><dd className="font-semibold tabular-nums text-gray-600">{format(m.previous)}</dd></div>
      </dl>
      <p className="mt-2 text-[11px] text-gray-600">{explanation}</p>
    </div>
  );
}

function CustomInputs({ value, onChange, max }: { value: CustomRanges; onChange: (v: CustomRanges) => void; max: string }) {
  const field = (key: keyof CustomRanges, label: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">{label}</span>
      <input type="date" className={inputCls} value={value[key]} max={max} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
    </label>
  );
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-3 sm:grid-cols-4">
      {field('aStart', 'Period A from')}
      {field('aEnd', 'Period A to')}
      {field('bStart', 'Period B from')}
      {field('bEnd', 'Period B to')}
    </div>
  );
}

const shiftKey = (key: string, days: number) => manilaDayKey(new Date(new Date(`${key}T00:00:00+08:00`).getTime() + days * 86_400_000));

export function SalesComparison() {
  const { filtered, now, filterSummary } = useBusinessData();
  const today = manilaDayKey(now);
  const [kind, setKind] = useState<ComparisonKind>('month');
  const [toDate, setToDate] = useState(true);
  const [custom, setCustom] = useState<CustomRanges>({
    aStart: shiftKey(today, -6),
    aEnd: today,
    bStart: shiftKey(today, -13),
    bEnd: shiftKey(today, -7),
  });
  const periods = usePeriods(kind, toDate, custom, now);

  const { comparison, chart } = useMemo(() => {
    const cur = withinRange(filtered, periods.current);
    const prev = withinRange(filtered, periods.previous);
    const g = autoGranularity(periods.current as DateRange);
    const curSeries = salesSeries(cur, periods.current, g);
    const prevSeries = salesSeries(prev, periods.previous, g);
    return {
      comparison: compareKpis(computeKpis(cur), computeKpis(prev)),
      chart: {
        current: curSeries.map((p, i) => ({ label: `${g === 'day' ? 'Day' : g === 'week' ? 'Wk' : g === 'month' ? 'Mo' : 'Yr'} ${i + 1}`, value: p.revenue })),
        previous: prevSeries.map((p, i) => ({ label: `${i + 1}`, value: p.revenue })),
      },
    };
  }, [filtered, periods]);

  return (
    <div className="space-y-4">
      <Panel title="Compare periods" subtitle={`${periods.currentLabel} vs ${periods.previousLabel}`}>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<ComparisonKind>
            ariaLabel="Comparison type"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'week', label: 'Week vs week' },
              { value: 'month', label: 'Month vs month' },
              { value: 'year', label: 'Year vs year' },
              { value: 'custom', label: 'Custom ranges' },
            ]}
          />
          {kind !== 'custom' && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={toDate} onChange={(e) => setToDate(e.target.checked)} />
              Like-for-like (same number of days so far)
            </label>
          )}
        </div>
        {kind === 'custom' && <div className="mt-3"><CustomInputs value={custom} onChange={setCustom} max={today} /></div>}
        <p className="mt-3 text-xs text-gray-600">
          {formatRange(periods.current)} compared with {formatRange(periods.previous)}
          {filterSummary.length ? ` · Filters: ${filterSummary.join('; ')}` : ''}
        </p>
      </Panel>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Revenue" m={comparison.revenue} format={peso} />
        <MetricCard label="Orders" m={comparison.orders} format={num} />
        <MetricCard label="Quantity sold" m={comparison.units} format={num} />
        <MetricCard label="Average order value" m={comparison.avgOrderValue} format={peso} />
      </div>

      <Panel title="Revenue side by side" subtitle="Solid: current period · dashed: comparison period, aligned by position">
        {comparison.revenue.current === 0 && comparison.revenue.previous === 0 ? (
          <Notice>No sales in either period for the current filters.</Notice>
        ) : (
          <AreaChart data={chart.current} comparison={chart.previous} color="#d6457e" valueFormatter={pesoCompact} ariaLabel="Revenue comparison" />
        )}
      </Panel>
    </div>
  );
}

export default SalesComparison;
