// Date range + combined filters (Modules 3 and 10). Every page and export reads the same state.
import { useMemo, useState } from 'react';
import { CalendarRange, Filter, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { ORDER_STATUSES, PAYMENT_STATUSES, manilaDayKey } from '../../../supabase/functions/_shared/salesCore';
import { PRESET_LABELS, formatRange, type RangePreset } from '../../lib/business/dateRanges';
import { UNATTRIBUTED_ID, activeFilterCount, distinctValues, type SalesFilters } from '../../lib/business/salesAnalytics';
import { useBusinessData } from './BusinessDataContext';
import { titleCase } from './format';
import { buttonCls, inputCls } from './styles';

const PRESETS: RangePreset[] = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_year',
  'last_year',
  'last_30_days',
  'last_90_days',
  'all_time',
  'custom',
];

type Props = {
  /** Hide the item/order filters (e.g. inventory pages only need the date range). */
  showDateOnly?: boolean;
};

type SelectProps = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  allLabel: string;
};

function FilterSelect({ label, value, onChange, options, allLabel }: SelectProps) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">{label}</span>
      <select className={`${inputCls} w-full pr-8`} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function DateControl() {
  const { selection, setSelection, range, now } = useBusinessData();
  const today = manilaDayKey(now);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Period</span>
        <select
          className={`${inputCls} pr-8`}
          value={selection.preset}
          onChange={(e) => {
            const preset = e.target.value as RangePreset;
            setSelection(
              preset === 'custom'
                ? { preset, customStart: selection.customStart ?? today, customEnd: selection.customEnd ?? today }
                : { preset },
            );
          }}
        >
          {PRESETS.map((p) => (
            <option key={p} value={p}>
              {PRESET_LABELS[p]}
            </option>
          ))}
        </select>
      </label>
      {selection.preset === 'custom' && (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">From</span>
            <input
              type="date"
              className={inputCls}
              value={selection.customStart ?? ''}
              max={today}
              onChange={(e) => setSelection({ ...selection, customStart: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">To</span>
            <input
              type="date"
              className={inputCls}
              value={selection.customEnd ?? ''}
              onChange={(e) => setSelection({ ...selection, customEnd: e.target.value })}
            />
          </label>
        </>
      )}
      <p className="flex h-9 items-center gap-1.5 text-xs font-medium text-gray-600">
        <CalendarRange className="h-3.5 w-3.5" aria-hidden />
        {formatRange(range)} · Manila time
      </p>
    </div>
  );
}

function useFilterOptions(filters: SalesFilters) {
  const { catalog, skus, orders } = useBusinessData();
  return useMemo(() => {
    const variantSkus = skus.filter((s) => s.variationId && (!filters.productId || s.productId === filters.productId));
    return {
      products: catalog.products.map((p) => ({ value: p.id, label: p.name })),
      variants: variantSkus.map((s) => ({ value: s.key, label: `${s.productName} · ${s.variationName}` })),
      categories: catalog.categories.map((c) => ({ value: c.id, label: c.name })),
      sellers: [
        ...catalog.sellers.map((s) => ({ value: s.id, label: s.active ? s.name : `${s.name} (inactive)` })),
        { value: UNATTRIBUTED_ID, label: 'Unattributed' },
      ],
      paymentMethods: distinctValues(orders, (o) => o.paymentMethod).map((m) => ({ value: m, label: m })),
      paymentStatuses: PAYMENT_STATUSES.map((s) => ({ value: s, label: titleCase(s) })),
      orderStatuses: ORDER_STATUSES.map((s) => ({ value: s, label: titleCase(s) })),
    };
  }, [catalog, skus, orders, filters.productId]);
}

export function FilterBar({ showDateOnly = false }: Props) {
  const { filters, setFilters, resetFilters, selection, setSelection } = useBusinessData();
  const [isOpen, setOpen] = useState(false);
  const options = useFilterOptions(filters);
  const count = activeFilterCount(filters);
  const set = (patch: Partial<SalesFilters>) => setFilters({ ...filters, ...patch });
  const isDefaultDate = selection.preset === 'this_month';

  const handleReset = () => {
    resetFilters();
    setSelection({ preset: 'this_month' });
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <DateControl />
        {!showDateOnly && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={`${buttonCls.secondary} lg:hidden`}
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => !o)}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
              Filters{count ? ` (${count})` : ''}
            </button>
            <button type="button" className={buttonCls.secondary} onClick={handleReset} disabled={count === 0 && isDefaultDate}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              Reset
            </button>
          </div>
        )}
      </div>

      {!showDateOnly && (
        <div className={`${isOpen ? 'grid' : 'hidden'} mt-3 grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2 lg:grid lg:grid-cols-5`}>
          <FilterSelect
            label="Product"
            value={filters.productId}
            onChange={(v) => set({ productId: v, skuKey: '' })}
            options={options.products}
            allLabel="All products"
          />
          <FilterSelect label="Variant / strength" value={filters.skuKey} onChange={(v) => set({ skuKey: v })} options={options.variants} allLabel="All variants" />
          <FilterSelect label="Category" value={filters.categoryId} onChange={(v) => set({ categoryId: v })} options={options.categories} allLabel="All categories" />
          <FilterSelect label="Seller" value={filters.sellerId} onChange={(v) => set({ sellerId: v })} options={options.sellers} allLabel="All sellers" />
          <FilterSelect
            label="Payment method"
            value={filters.paymentMethod}
            onChange={(v) => set({ paymentMethod: v })}
            options={options.paymentMethods}
            allLabel="All methods"
          />
          <FilterSelect
            label="Payment status"
            value={filters.paymentStatus}
            onChange={(v) => set({ paymentStatus: v })}
            options={options.paymentStatuses}
            allLabel="Any payment status"
          />
          <FilterSelect
            label="Order status"
            value={filters.orderStatus}
            onChange={(v) => set({ orderStatus: v })}
            options={options.orderStatuses}
            allLabel="Any order status"
          />
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Customer</span>
            <input
              className={`${inputCls} w-full`}
              value={filters.customer}
              placeholder="Name, phone or email"
              onChange={(e) => set({ customer: e.target.value })}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Order ID</span>
            <input
              className={`${inputCls} w-full`}
              value={filters.orderQuery}
              placeholder="e.g. PA-0012"
              onChange={(e) => set({ orderQuery: e.target.value })}
            />
          </label>
          {count > 0 && (
            <p className="flex items-end gap-1.5 pb-2 text-xs font-medium text-brand-700">
              <Filter className="h-3.5 w-3.5" aria-hidden />
              {count} filter{count === 1 ? '' : 's'} applied to every page and export
            </p>
          )}
        </div>
      )}
    </div>
  );
}
