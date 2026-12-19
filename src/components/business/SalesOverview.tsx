// Sales Overview (Modules 1 + 9): KPIs with growth vs the comparable period, trends, peaks, seasonality.
import { useMemo, useState } from 'react';
import AreaChart from '../charts/AreaChart';
import BarChart from '../charts/BarChart';
import DonutChart from '../charts/DonutChart';
import HBarList from '../charts/HBarList';
import { autoGranularity, type Granularity } from '../../lib/business/dateRanges';
import {
  breakdown,
  byPaymentMethod,
  bySeller,
  compareKpis,
  computeKpis,
  hourProfile,
  peakDays,
  productSalesTable,
  salesSeries,
  seasonality,
  weekdayProfile,
} from '../../lib/business/salesAnalytics';
import { useBusinessData } from './BusinessDataContext';
import { num, peso, pesoCompact, signedPct, skuLabel } from './format';
import { EmptyState, KpiCard, Notice, Panel, Segmented } from './ui';

const BRAND = '#d6457e';
const INK = '#334155';
const PALETTE = ['#d6457e', '#334155', '#d97706', '#0ea5e9', '#10b981', '#8b5cf6', '#f43f5e', '#64748b'];

const GRANULARITY_OPTIONS: { value: Granularity | 'auto'; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
];

function useOverview(granularity: Granularity | 'auto') {
  const { inRange, previous, range, baseline, skus, index, catalog, filtered, now } = useBusinessData();
  return useMemo(() => {
    const g = granularity === 'auto' ? autoGranularity(range) : granularity;
    const kpis = computeKpis(inRange);
    const prevKpis = previous ? computeKpis(previous) : null;
    const series = salesSeries(inRange, range, g);
    const prevSeries = previous && baseline.previous ? salesSeries(previous, baseline.previous, g) : null;
    const products = productSalesTable(inRange, skus, index, range)
      .filter((r) => r.units > 0)
      .sort((a, b) => b.units - a.units);
    return {
      g,
      kpis,
      comparison: prevKpis ? compareKpis(kpis, prevKpis) : null,
      series,
      prevSeries,
      products,
      payments: breakdown(inRange, byPaymentMethod),
      sellers: breakdown(inRange, bySeller(catalog.sellers)),
      weekdays: weekdayProfile(inRange),
      hours: hourProfile(inRange),
      peaks: peakDays(inRange, 5),
      season: seasonality(filtered, now),
    };
  }, [granularity, inRange, previous, range, baseline, skus, index, catalog.sellers, filtered, now]);
}

function KpiGrid({ data }: { data: ReturnType<typeof useOverview> }) {
  const { baseline, inRange } = useBusinessData();
  const { kpis, comparison } = data;
  const isItemScoped = inRange.some((s) => s.scoped);
  const growth = comparison?.revenue;
  const growthValue =
    !growth ? '—' : growth.trend === 'new' ? 'New sales' : growth.trend === 'none' ? 'No sales' : signedPct(growth.pct);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
      <div className="col-span-2">
        <KpiCard
          emphasis
          label={isItemScoped ? 'Revenue (matching items)' : 'Total revenue'}
          value={peso(kpis.revenue)}
          hint={baseline.label ? `${baseline.label}: ${peso(comparison?.revenue.previous ?? 0)}` : 'All recorded sales'}
          comparison={comparison?.revenue}
        />
      </div>
      <KpiCard label="Orders" value={num(kpis.orders)} comparison={comparison?.orders} />
      <KpiCard label="Products sold" value={num(kpis.units)} hint="Units across all variants" comparison={comparison?.units} />
      <KpiCard label="Avg order value" value={peso(kpis.avgOrderValue)} comparison={comparison?.avgOrderValue} />
      <KpiCard label="Discounts given" value={peso(kpis.discounts)} comparison={comparison?.discounts} />
      <div className="col-span-2 lg:col-span-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl bg-gray-50 px-4 py-2 text-xs text-gray-600">
          <span>
            <strong className="text-gray-900">Sales growth:</strong> {growthValue} {baseline.label}
          </span>
          {isItemScoped ? (
            <span>
              <strong className="text-gray-900">Product filter on:</strong> revenue is the matching items at the price paid,
              before order discounts and shipping (same as the product table)
            </span>
          ) : (
            <span>
              <strong className="text-gray-900">Shipping collected:</strong> {peso(kpis.shipping)}
            </span>
          )}
          <span>
            <strong className="text-gray-900">Excluded:</strong> {num(kpis.voidedOrders)} cancelled, refunded or failed-payment order
            {kpis.voidedOrders === 1 ? '' : 's'} ({peso(kpis.voidedValue)})
          </span>
        </div>
      </div>
    </div>
  );
}

function TrendPanels({ data, granularity, setGranularity }: {
  data: ReturnType<typeof useOverview>;
  granularity: Granularity | 'auto';
  setGranularity: (g: Granularity | 'auto') => void;
}) {
  const revenue = data.series.map((p) => ({ label: p.label, value: p.revenue }));
  const previous = data.prevSeries?.map((p, i) => ({ label: data.series[i]?.label ?? p.label, value: p.revenue }));
  const hasSales = data.kpis.orders > 0;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <Panel
        className="xl:col-span-2"
        title="Revenue over time"
        subtitle={previous ? 'Dashed line: comparable previous period' : undefined}
        actions={<Segmented ariaLabel="Chart granularity" value={granularity} options={GRANULARITY_OPTIONS} onChange={setGranularity} />}
      >
        {hasSales ? (
          <AreaChart data={revenue} comparison={previous} color={BRAND} valueFormatter={pesoCompact} ariaLabel="Revenue over time" />
        ) : (
          <EmptyState title="No sales in this period" message="Try a wider date range or clear some filters." />
        )}
      </Panel>
      <Panel title="Order volume">
        {hasSales ? (
          <BarChart data={data.series.map((p) => ({ label: p.label, value: p.orders }))} color={INK} valueFormatter={num} ariaLabel="Orders over time" />
        ) : (
          <EmptyState title="No orders yet" />
        )}
      </Panel>
    </div>
  );
}

function BreakdownPanels({ data }: { data: ReturnType<typeof useOverview> }) {
  const products = data.products.slice(0, 10).map((r) => ({
    label: skuLabel(r.sku.productName, r.sku.variationName),
    value: r.units,
    sublabel: peso(r.revenue),
  }));
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Panel title="Quantity sold by product" subtitle="Top 10 variants by units">
        <HBarList data={products} color={BRAND} valueFormatter={num} emptyMessage="No products sold in this period" />
      </Panel>
      <Panel title="Payment methods">
        {data.payments.length ? (
          <DonutChart
            data={data.payments.map((s, i) => ({ label: s.label, value: s.revenue, color: PALETTE[i % PALETTE.length] }))}
            valueFormatter={peso}
            centerLabel="Revenue"
            centerValue={pesoCompact(data.kpis.revenue)}
            size={170}
            stacked
          />
        ) : (
          <EmptyState title="No payments in this period" />
        )}
      </Panel>
      <Panel title="Sales by seller" subtitle="Unattributed orders are shown separately">
        <HBarList
          data={data.sellers.map((s) => ({ label: s.label, value: s.revenue, sublabel: `${num(s.orders)} orders` }))}
          color={INK}
          valueFormatter={pesoCompact}
          emptyMessage="No seller sales in this period"
        />
      </Panel>
    </div>
  );
}

function PatternPanels({ data }: { data: ReturnType<typeof useOverview> }) {
  const busiestHour = [...data.hours].sort((a, b) => b.orders - a.orders)[0];
  const busiestDay = [...data.weekdays].sort((a, b) => b.revenue - a.revenue)[0];
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Panel title="Sales by day of week" subtitle={busiestDay?.revenue ? `Strongest: ${busiestDay.label}` : undefined}>
        <BarChart data={data.weekdays.map((d) => ({ label: d.label, value: d.revenue }))} color={BRAND} valueFormatter={pesoCompact} ariaLabel="Revenue by weekday" />
      </Panel>
      <Panel title="Orders by hour" subtitle={busiestHour?.orders ? `Peak hour: ${busiestHour.label} (Manila)` : undefined}>
        <BarChart data={data.hours.map((h) => ({ label: h.label.slice(0, 2), value: h.orders }))} color={INK} valueFormatter={num} ariaLabel="Orders by hour" />
      </Panel>
      <Panel title="Peak days" subtitle="Highest-revenue days in this period">
        {data.peaks.length ? (
          <ol className="space-y-2">
            {data.peaks.map((p, i) => (
              <li key={p.day} className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-brand-700 ring-1 ring-gray-200">{i + 1}</span>
                  <span className="whitespace-nowrap font-medium text-gray-800">{p.day}</span>
                </span>
                <span className="text-right tabular-nums">
                  <span className="block whitespace-nowrap font-semibold text-gray-900">{peso(p.revenue)}</span>
                  <span className="block text-xs text-gray-600">{num(p.orders)} orders</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState title="No sales yet" />
        )}
      </Panel>
    </div>
  );
}

function SeasonalityPanel({ data }: { data: ReturnType<typeof useOverview> }) {
  const { season } = data;
  return (
    <Panel title="Seasonality" subtitle="Average revenue per calendar month across all years (current filters, all dates)">
      {season.sufficient ? (
        <BarChart data={season.months.map((m) => ({ label: m.label, value: m.revenue }))} color={BRAND} valueFormatter={pesoCompact} ariaLabel="Average revenue by month" />
      ) : (
        <Notice>
          Seasonality needs at least 12 months of sales history; there are {season.historyMonths} so far. Monthly
          patterns will appear here automatically once enough history exists.
        </Notice>
      )}
    </Panel>
  );
}

export function SalesOverview() {
  const [granularity, setGranularity] = useState<Granularity | 'auto'>('auto');
  const data = useOverview(granularity);
  return (
    <div className="space-y-4">
      <KpiGrid data={data} />
      <TrendPanels data={data} granularity={granularity} setGranularity={setGranularity} />
      <BreakdownPanels data={data} />
      <PatternPanels data={data} />
      <SeasonalityPanel data={data} />
    </div>
  );
}

export default SalesOverview;
