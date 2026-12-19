// Shared presentational pieces for the Business Management suite.
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Inbox, Loader2, Minus, Sparkles } from 'lucide-react';
import type { MetricComparison } from '../../lib/business/salesAnalytics';
import { signedPct } from './format';

type PanelProps = {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function Panel({ title, subtitle, actions, children, className = '' }: PanelProps) {
  return (
    <section className={`rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-bold text-gray-900">
            <span className="h-5 w-1 rounded-full bg-brand-600" aria-hidden />
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 pl-3 text-xs text-gray-600">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

const TREND_STYLE = {
  up: { cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Icon: ArrowUpRight },
  down: { cls: 'bg-rose-50 text-rose-700 ring-rose-200', Icon: ArrowDownRight },
  flat: { cls: 'bg-gray-50 text-gray-600 ring-gray-200', Icon: Minus },
  new: { cls: 'bg-sky-50 text-sky-700 ring-sky-200', Icon: Sparkles },
  none: { cls: 'bg-gray-50 text-gray-600 ring-gray-200', Icon: Minus },
} as const;

/** Up/down indicator. A zero baseline shows "New" or "No sales" instead of a misleading percentage. */
export function TrendBadge({ comparison, invert = false }: { comparison: MetricComparison; invert?: boolean }) {
  const trend = invert && (comparison.trend === 'up' || comparison.trend === 'down')
    ? (comparison.trend === 'up' ? 'down' : 'up')
    : comparison.trend;
  const { cls, Icon } = TREND_STYLE[trend];
  const label =
    comparison.trend === 'new' ? 'New' : comparison.trend === 'none' ? 'No sales' : signedPct(comparison.pct);
  const direction = comparison.trend === 'up' ? 'increase' : comparison.trend === 'down' ? 'decrease' : '';
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${cls}`}
      aria-label={direction ? `${label} ${direction}` : label}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}

type KpiCardProps = {
  label: string;
  value: string;
  hint?: string;
  comparison?: MetricComparison;
  emphasis?: boolean;
};

export function KpiCard({ label, value, hint, comparison, emphasis = false }: KpiCardProps) {
  const surface = emphasis
    ? 'bg-gradient-to-br from-brand-700 to-brand-900 text-white border-transparent'
    : 'bg-white text-gray-900 border-gray-200';
  return (
    <div className={`flex min-w-0 flex-col justify-between rounded-2xl border p-4 shadow-sm ${surface}`}>
      <div className="flex items-start justify-between gap-2">
        <p className={`text-xs font-semibold uppercase tracking-wide ${emphasis ? 'text-white/90' : 'text-gray-600'}`}>{label}</p>
        {comparison && <TrendBadge comparison={comparison} />}
      </div>
      <p className={`mt-3 truncate font-bold tabular-nums ${emphasis ? 'text-3xl' : 'text-2xl'}`}>{value}</p>
      {hint && <p className={`mt-1 text-xs ${emphasis ? 'text-white/90' : 'text-gray-600'}`}>{hint}</p>}
    </div>
  );
}

export function EmptyState({ title, message }: { title: string; message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-gray-50/60 px-4 py-10 text-center">
      <Inbox className="mb-2 h-6 w-6 text-gray-500" aria-hidden />
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      {message && <p className="mt-1 max-w-sm text-xs text-gray-600">{message}</p>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
          Try again
        </button>
      )}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'success' | 'warning'; children: ReactNode }) {
  const cls = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
  }[tone];
  return (
    <div role={tone === 'success' ? 'status' : undefined} className={`rounded-xl border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-600" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

type SegmentedProps<T extends string> = {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  ariaLabel: string;
};

export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            value === o.value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-800'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  new: 'bg-sky-50 text-sky-700 ring-sky-200',
  confirmed: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  processing: 'bg-amber-50 text-amber-700 ring-amber-200',
  shipped: 'bg-violet-50 text-violet-700 ring-violet-200',
  delivered: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  cancelled: 'bg-gray-100 text-gray-600 ring-gray-200',
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  failed: 'bg-rose-50 text-rose-700 ring-rose-200',
  refunded: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export function StatusPill({ value }: { value: string }) {
  const tone = STATUS_TONE[value] ?? 'bg-gray-50 text-gray-600 ring-gray-200';
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ring-1 ring-inset ${tone}`}>
      {value}
    </span>
  );
}
