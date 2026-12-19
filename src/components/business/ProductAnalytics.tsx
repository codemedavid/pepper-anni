// Product Analytics (Modules 5 + 6): every product/variant (zero sales included), per-period units,
// and rankings by quantity or revenue.
import { useMemo, useState } from 'react';
import { ArrowDownUp, Download, Search } from 'lucide-react';
import BarChart from '../charts/BarChart';
import { rangeDays, type Granularity } from '../../lib/business/dateRanges';
import {
  productRankings,
  productSalesTable,
  skuUnitsSeries,
  type ProductSalesRow,
  type RankMetric,
  type RankedRow,
} from '../../lib/business/salesAnalytics';
import { useBusinessData } from './BusinessDataContext';
import { dec, num, peso, pct, signed, skuLabel } from './format';
import { useReportExport } from './useReportExport';
import { EmptyState, ErrorBanner, Notice, Panel, Segmented, TrendBadge } from './ui';
import { buttonCls, inputCls } from './styles';

type SortKey = 'name' | 'stock' | 'units' | 'revenue' | 'share' | 'avg';

const SORTERS: Record<SortKey, (r: ProductSalesRow) => number | string> = {
  name: (r) => skuLabel(r.sku.productName, r.sku.variationName).toLowerCase(),
  stock: (r) => r.sku.stock,
  units: (r) => r.units,
  revenue: (r) => r.revenue,
  share: (r) => r.share,
  avg: (r) => r.avgMonthlyUnits ?? -1,
};

const COLUMNS: { key: SortKey; label: string; align?: 'right' }[] = [
  { key: 'name', label: 'Product / variant' },
  { key: 'stock', label: 'Stock', align: 'right' },
  { key: 'units', label: 'Qty sold', align: 'right' },
  { key: 'revenue', label: 'Revenue', align: 'right' },
  { key: 'share', label: '% of revenue', align: 'right' },
  { key: 'avg', label: 'Avg / month', align: 'right' },
];

function useProductData(metric: RankMetric) {
  const { inRange, previous, skus, index, range, baseline } = useBusinessData();
  return useMemo(() => {
    const rows = productSalesTable(inRange, skus, index, range);
    const prevRows = previous && baseline.previous ? productSalesTable(previous, skus, index, baseline.previous) : [];
    const days = Math.max(1, rangeDays(baseline.current));
    return { rows, rankings: productRankings(rows, prevRows, metric, days, 10) };
  }, [inRange, previous, skus, index, range, baseline, metric]);
}

function ProductTable({ rows, selectedKey, onSelect }: { rows: ProductSalesRow[]; selectedKey: string | null; onSelect: (key: string) => void }) {
  const { catalog } = useBusinessData();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'units', desc: true });

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter(
      (r) =>
        (!category || r.sku.categoryId === category) &&
        (!q || skuLabel(r.sku.productName, r.sku.variationName).toLowerCase().includes(q)),
    );
    const f = SORTERS[sort.key];
    return [...list].sort((a, b) => {
      const va = f(a);
      const vb = f(b);
      const cmp = typeof va === 'string' ? va.localeCompare(vb as string) : (va as number) - (vb as number);
      return sort.desc ? -cmp : cmp;
    });
  }, [rows, query, category, sort]);

  const handleSort = (key: SortKey) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'name' }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="relative flex-1 sm:max-w-xs">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-600" aria-hidden />
          <input className={`${inputCls} w-full pl-9`} placeholder="Search product or strength" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {catalog.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {visible.length === 0 ? (
        <EmptyState title="No products match your search" />
      ) : (
        <div className="-mx-4 max-h-[560px] overflow-auto sm:mx-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-gray-600 shadow-[0_1px_0_#e5e7eb]">
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.key} className={`py-2 font-semibold first:pl-4 sm:first:pl-0 ${c.align === 'right' ? 'text-right' : ''}`} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => handleSort(c.key)}>
                      {c.label}
                      <ArrowDownUp className={`h-3 w-3 ${sort.key === c.key ? 'text-brand-600' : 'text-gray-500'}`} aria-hidden />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visible.map((r) => (
                <tr
                  key={r.sku.key}
                  onClick={() => onSelect(r.sku.key)}
                  className={`cursor-pointer ${selectedKey === r.sku.key ? 'bg-brand-50/60' : 'hover:bg-gray-50'} ${r.units === 0 ? 'text-gray-600' : 'text-gray-800'}`}
                >
                  <td className="py-2 pl-4 sm:pl-0">
                    <span className="font-medium">{r.sku.productName}</span>
                    {r.sku.variationName && <span className="ml-1 text-gray-600">· {r.sku.variationName}</span>}
                    <span className="block text-[11px] text-gray-600">{r.sku.categoryName}{r.sku.archived ? ' · no longer in catalog' : ''}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{r.sku.archived ? '—' : num(r.sku.stock)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{num(r.units)}</td>
                  <td className="py-2 text-right tabular-nums">{peso(r.revenue)}</td>
                  <td className="py-2 text-right tabular-nums">{pct(r.share)}</td>
                  <td className="py-2 text-right tabular-nums">{dec(r.avgMonthlyUnits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-600">Revenue is the line subtotal at the price each customer paid. Average per month is shown for periods of 7 days or more.</p>
    </div>
  );
}

function SkuTrend({ skuKey }: { skuKey: string | null }) {
  const { filtered, index, range, skus } = useBusinessData();
  const [g, setG] = useState<Granularity>('week');
  const sku = skus.find((s) => s.key === skuKey);
  const series = useMemo(() => (skuKey ? skuUnitsSeries(filtered, skuKey, index, range, g) : []), [filtered, skuKey, index, range, g]);
  const total = series.reduce((s, p) => s + p.units, 0);
  return (
    <Panel
      title={sku ? skuLabel(sku.productName, sku.variationName) : 'Units sold per period'}
      subtitle={sku ? `${num(total)} units in this period` : 'Select a product row to see its daily, weekly, monthly or yearly units'}
      actions={
        <Segmented<Granularity>
          ariaLabel="Units period"
          value={g}
          onChange={setG}
          options={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }, { value: 'year', label: 'Yearly' }]}
        />
      }
    >
      {sku ? (
        <BarChart data={series.map((p) => ({ label: p.label, value: p.units }))} color="#d6457e" valueFormatter={num} ariaLabel="Units sold per period" />
      ) : (
        <EmptyState title="No product selected" />
      )}
    </Panel>
  );
}

function RankList({ title, rows, metric, empty, showChange = false }: { title: string; rows: RankedRow[]; metric: RankMetric; empty: string; showChange?: boolean }) {
  const value = (r: RankedRow) => (metric === 'units' ? `${num(r.units)} units` : peso(r.revenue));
  return (
    <div className="rounded-xl border border-gray-100 p-3">
      <h3 className="mb-2 text-sm font-bold text-gray-900">{title}</h3>
      {rows.length === 0 ? (
        <p className="py-3 text-xs text-gray-600">{empty}</p>
      ) : (
        <ol className="space-y-1.5">
          {rows.map((r, i) => (
            <li key={r.sku.key} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate"><span className="mr-1.5 text-xs font-bold text-gray-600">{i + 1}</span>{skuLabel(r.sku.productName, r.sku.variationName)}</span>
              <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-gray-600">
                {showChange ? (metric === 'units' ? signed(r.change.diff) : signed(r.change.diff, peso)) : value(r)}
                {showChange && <TrendBadge comparison={r.change} />}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Rankings({ metric, setMetric, rankings }: { metric: RankMetric; setMetric: (m: RankMetric) => void; rankings: ReturnType<typeof productRankings> }) {
  const { baseline } = useBusinessData();
  return (
    <Panel
      title="Product rankings"
      subtitle={baseline.label ? `Demand changes ${baseline.label}` : 'Demand changes need a comparable period (not available for All time)'}
      actions={<Segmented<RankMetric> ariaLabel="Ranking metric" value={metric} onChange={setMetric} options={[{ value: 'units', label: 'Quantity' }, { value: 'revenue', label: 'Revenue' }]} />}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <RankList title="Top sellers" rows={rankings.top} metric={metric} empty="No sales in this period" />
        <RankList title="Fast-moving (units / day)" rows={rankings.fastMoving} metric={metric} empty="No sales in this period" />
        <RankList title="Slow-moving" rows={rankings.slowMoving} metric={metric} empty="Not enough products sold to compare" />
        <RankList title="Increasing demand" rows={rankings.increasing} metric={metric} empty="No increases vs the previous period" showChange />
        <RankList title="Decreasing demand" rows={rankings.decreasing} metric={metric} empty="No decreases vs the previous period" showChange />
        <div className="rounded-xl border border-gray-100 p-3">
          <h3 className="mb-2 text-sm font-bold text-gray-900">Zero sales ({rankings.zeroSales.length})</h3>
          {rankings.zeroSales.length === 0 ? (
            <p className="py-3 text-xs text-gray-600">Every product sold at least once</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-auto text-sm text-gray-600">
              {rankings.zeroSales.map((r) => <li key={r.sku.key} className="truncate">{skuLabel(r.sku.productName, r.sku.variationName)} <span className="text-xs text-gray-600">· {num(r.sku.stock)} in stock</span></li>)}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  );
}

export function ProductAnalytics() {
  const [metric, setMetric] = useState<RankMetric>('units');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const { rows, rankings } = useProductData(metric);
  const exporter = useReportExport();
  return (
    <div className="space-y-4">
      <Panel
        title="Product sales"
        subtitle={`${num(rows.length)} products and variants, including those with no sales`}
        actions={
          <button type="button" className={buttonCls.secondary} disabled={exporter.busy !== null} onClick={() => exporter.run('products')}>
            <Download className="h-4 w-4" aria-hidden />
            {exporter.busy ? 'Preparing…' : 'Export .xlsx'}
          </button>
        }
      >
        {exporter.error && <div className="mb-3"><ErrorBanner message={exporter.error} /></div>}
        {exporter.lastFile && <div className="mb-3"><Notice tone="success">Downloaded {exporter.lastFile}</Notice></div>}
        <ProductTable rows={rows} selectedKey={selectedKey} onSelect={setSelectedKey} />
      </Panel>
      <SkuTrend skuKey={selectedKey} />
      <Rankings metric={metric} setMetric={setMetric} rankings={rankings} />
    </div>
  );
}

export default ProductAnalytics;
