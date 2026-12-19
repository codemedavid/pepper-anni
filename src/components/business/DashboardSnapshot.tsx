// Live "Sales snapshot" on the admin dashboard home: today / week / month, a 14-day trend, what needs
// action now, stock alerts and this month's best sellers. Reads the same data as the full reports.
import { useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronRight, PackageX, RefreshCw, Send, ShoppingBag, Trophy } from 'lucide-react';
import AreaChart from '../charts/AreaChart';
import { buildQuickView, QUICK_TREND_DAYS } from '../../lib/business/quickView';
import { useBusinessData } from './BusinessDataContext';
import type { SectionId } from './BusinessSuite';
import { manilaDateTime, num, peso, pesoCompact } from './format';
import { EmptyState, ErrorBanner, KpiCard, Panel } from './ui';

const BRAND = '#A8285A';

type Props = {
  onOpenSection: (section: SectionId) => void;
  onOpenOrders: () => void;
};

type AttentionRow = { key: string; label: string; hint: string; count: number; Icon: LucideIcon; tone: string; onClick: () => void };

function AttentionList({ rows }: { rows: AttentionRow[] }) {
  const allClear = rows.every((r) => r.count === 0);
  if (allClear) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-3 text-sm font-medium text-emerald-800">
        <CheckCircle2 className="h-4 w-4" aria-hidden /> All caught up: nothing waiting.
      </p>
    );
  }
  return (
    <ul className="space-y-1.5">
      {rows.map(({ key, label, hint, count, Icon, tone, onClick }) => (
        <li key={key}>
          <button
            type="button"
            onClick={onClick}
            className="group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${count ? tone : 'bg-gray-100 text-gray-600'}`}>
              <Icon className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-gray-900">{label}</span>
              <span className="block text-xs text-gray-600">{hint}</span>
            </span>
            <span className={`text-lg font-bold tabular-nums ${count ? 'text-gray-900' : 'text-gray-600'}`}>{num(count)}</span>
            <ChevronRight className="h-4 w-4 text-gray-600 group-hover:text-gray-800" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function TrendStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 px-3 py-2.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-gray-600">{label}</dt>
      <dd className="mt-0.5 text-lg font-bold tabular-nums text-gray-900">{value}</dd>
      {hint && <dd className="text-xs text-gray-700">{hint}</dd>}
    </div>
  );
}

function SnapshotSkeleton() {
  return (
    <div className="grid animate-pulse gap-4 lg:grid-cols-12" role="status" aria-label="Loading sales snapshot">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-32 rounded-2xl bg-white ring-1 ring-gray-200 lg:col-span-4" />
      ))}
      <div className="h-64 rounded-2xl bg-white ring-1 ring-gray-200 lg:col-span-8" />
      <div className="h-64 rounded-2xl bg-white ring-1 ring-gray-200 lg:col-span-4" />
    </div>
  );
}

export function DashboardSnapshot({ onOpenSection, onOpenOrders }: Props) {
  const { status, error, orders, skus, now, loadedAt, reload, isRefreshing } = useBusinessData();
  const view = useMemo(() => buildQuickView(orders, skus, now), [orders, skus, now]);
  const trend = useMemo(() => view.trend.map((p) => ({ label: p.label, value: p.revenue })), [view.trend]);

  const attention: AttentionRow[] = [
    { key: 'confirm', label: 'Orders to confirm', hint: 'New orders waiting for payment check', count: view.attention.toConfirm, Icon: ShoppingBag, tone: 'bg-brand-50 text-brand-700', onClick: onOpenOrders },
    { key: 'ship', label: 'Orders to ship', hint: 'Confirmed or processing', count: view.attention.toShip, Icon: Send, tone: 'bg-sky-50 text-sky-700', onClick: onOpenOrders },
    { key: 'low', label: 'Low stock', hint: `${view.stock.threshold} or fewer left`, count: view.stock.low, Icon: AlertTriangle, tone: 'bg-amber-50 text-amber-700', onClick: () => onOpenSection('inventory') },
    { key: 'out', label: 'Out of stock', hint: 'Not available to order', count: view.stock.out, Icon: PackageX, tone: 'bg-rose-50 text-rose-700', onClick: () => onOpenSection('inventory') },
  ];

  return (
    <section aria-labelledby="sales-snapshot-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="sales-snapshot-heading" className="font-heading text-xl font-bold text-gray-900">Sales snapshot</h2>
          <p className="text-sm text-gray-600">
            Manila time{loadedAt ? ` · updated ${manilaDateTime(loadedAt.toISOString()).slice(11)}` : ''} · cancelled, refunded
            and failed payments excluded
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void reload()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-gray-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onOpenSection('overview')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-gray-800"
          >
            Full report <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>

      {status === 'error' && <ErrorBanner message={error ?? 'Could not load sales.'} onRetry={() => void reload()} />}
      {status === 'loading' && <SnapshotSkeleton />}
      {status === 'ready' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="grid gap-4 sm:grid-cols-3 lg:col-span-12">
            {view.periods.map((p) => (
              <KpiCard
                key={p.id}
                label={p.label}
                value={peso(p.revenue)}
                hint={`${num(p.orders)} ${p.orders === 1 ? 'order' : 'orders'} · ${p.baselineLabel}`}
                comparison={p.comparison}
                emphasis={p.id === 'today'}
              />
            ))}
          </div>

          <Panel title={`Last ${QUICK_TREND_DAYS} days`} subtitle="Daily revenue" className="lg:col-span-8">
            <AreaChart data={trend} height={240} color={BRAND} valueFormatter={pesoCompact} ariaLabel={`Daily revenue, last ${QUICK_TREND_DAYS} days`} />
            <dl className="mt-4 grid grid-cols-1 gap-2 border-t border-gray-200 pt-4 sm:grid-cols-3">
              <TrendStat label={`${QUICK_TREND_DAYS}-day revenue`} value={peso(view.trendSummary.revenue)} hint={`${num(view.trendSummary.orders)} orders`} />
              <TrendStat label="Average per day" value={peso(view.trendSummary.avgPerDay)} />
              <TrendStat
                label="Best day"
                value={view.trendSummary.bestDay ? peso(view.trendSummary.bestDay.revenue) : '—'}
                hint={view.trendSummary.bestDay?.label}
              />
            </dl>
          </Panel>

          <div className="space-y-4 lg:col-span-4">
            <Panel title="Needs attention">
              <AttentionList rows={attention} />
            </Panel>
            <Panel title="Top sellers this month" actions={<Trophy className="h-4 w-4 text-amber-600" aria-hidden />}>
              {view.topProducts.length ? (
                <ol className="space-y-2">
                  {view.topProducts.map((t, i) => (
                    <li key={t.key} className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-800">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900" title={t.label}>{t.label}</span>
                      <span className="text-right text-xs text-gray-700">
                        <span className="block font-semibold text-gray-900">{num(t.units)} sold</span>
                        {pesoCompact(t.revenue)}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState title="No sales yet this month" />
              )}
            </Panel>
          </div>
        </div>
      )}
    </section>
  );
}

export default DashboardSnapshot;
