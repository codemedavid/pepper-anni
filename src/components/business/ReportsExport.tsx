// Reports & Export (Module 11): every Excel report in one place. Each export reloads the latest data
// from the server first, then applies the current period and filters where relevant.
import { CalendarDays, Download, FileSpreadsheet, Filter, Loader2, Package, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatRange } from '../../lib/business/dateRanges';
import { REPORTS, type ReportKind } from '../../lib/business/reportSpecs';
import { useBusinessData } from './BusinessDataContext';
import { useReportExport } from './useReportExport';
import { ErrorBanner, Notice, Panel } from './ui';

const GROUPS: { title: string; kinds: ReportKind[]; Icon: LucideIcon }[] = [
  { title: 'Complete history', kinds: ['transactions'], Icon: FileSpreadsheet },
  { title: 'Sales by period', kinds: ['daily', 'weekly', 'monthly', 'yearly'], Icon: CalendarDays },
  { title: 'Products & inventory', kinds: ['products', 'inventory'], Icon: Package },
  { title: 'Sellers', kinds: ['sellers'], Icon: Users },
  { title: 'Custom', kinds: ['custom'], Icon: Filter },
];

const SHEETS: Record<ReportKind, string> = {
  transactions: 'Orders · Order Items · Sales Summary · Product Sales · Seller Performance · Inventory',
  daily: 'Sales Summary · Orders · Order Items',
  weekly: 'Sales Summary · Orders · Order Items',
  monthly: 'Sales Summary · Orders · Order Items',
  yearly: 'Sales Summary · Orders · Order Items',
  products: 'Product Sales',
  sellers: 'Seller Performance',
  inventory: 'Inventory (with estimates)',
  custom: 'Orders · Order Items · Sales Summary · Product Sales · Seller Performance',
};

export function ReportsExport() {
  const { range, filterSummary } = useBusinessData();
  const exporter = useReportExport();
  return (
    <div className="space-y-4">
      <Notice>
        Period-based reports use <strong>{formatRange(range)}</strong>
        {filterSummary.length ? <> with filters: {filterSummary.join('; ')}</> : ' with no filters'}. Change them in the bar
        above. Every file is built from the latest data at the moment you export; customer phone numbers and order IDs
        keep their exact format.
      </Notice>
      {exporter.error && <ErrorBanner message={exporter.error} />}
      {exporter.lastFile && <Notice tone="success">Downloaded {exporter.lastFile}</Notice>}
      {GROUPS.map(({ title, kinds, Icon }) => (
        <Panel key={title} title={title}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {kinds.map((kind) => {
              const meta = REPORTS[kind];
              const isBusy = exporter.busy === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  disabled={exporter.busy !== null}
                  onClick={() => exporter.run(kind)}
                  className="group flex h-full flex-col rounded-xl border border-gray-200 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60 disabled:hover:translate-y-0"
                >
                  <span className="flex items-center gap-2 text-sm font-bold text-gray-900">
                    <Icon className="h-4 w-4 text-brand-600" aria-hidden />
                    {meta.label}
                  </span>
                  <span className="mt-1 text-xs text-gray-600">{meta.description}</span>
                  <span className="mt-2 text-[11px] text-gray-600">Sheets: {SHEETS[kind]}</span>
                  <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700">
                    {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
                    {isBusy ? 'Preparing file…' : meta.usesRange ? `Download (${formatRange(range)})` : 'Download .xlsx'}
                  </span>
                </button>
              );
            })}
          </div>
        </Panel>
      ))}
    </div>
  );
}

export default ReportsExport;
