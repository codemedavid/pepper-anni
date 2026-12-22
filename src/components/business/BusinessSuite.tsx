// Business Management shell (Module 14): section navigation (sidebar on desktop, scrollable tabs on
// mobile), shared filters, data loading/refresh and error states for every Business Management page.
import { useAdminRoute } from '../admin/useAdminRoute';
import { useCallback, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeft,
  BarChart3,
  Boxes,
  FileSpreadsheet,
  GitCompareArrows,
  LayoutDashboard,
  Package,
  ReceiptText,
  RefreshCw,
  Sheet,
  Users,
} from 'lucide-react';
import { useBusinessData } from './BusinessDataContext';
import { FilterBar } from './FilterBar';
import { manilaDateTime } from './format';
import { GoogleSheetsSettings } from './GoogleSheetsSettings';
import { InventoryManagement } from './InventoryManagement';
import { ProductAnalytics } from './ProductAnalytics';
import { ReportsExport } from './ReportsExport';
import { SalesComparison } from './SalesComparison';
import { SalesOverview } from './SalesOverview';
import { SalesRecords } from './SalesRecords';
import { SellerAnalytics } from './SellerAnalytics';
import { ErrorBanner, LoadingBlock } from './ui';

export type SectionId =
  | 'overview'
  | 'records'
  | 'products'
  | 'sellers'
  | 'comparison'
  | 'inventory'
  | 'reports'
  | 'sheets';

type FilterMode = 'full' | 'date' | 'none';

interface Section {
  id: SectionId;
  label: string;
  Icon: LucideIcon;
  filters: FilterMode;
}

const SECTIONS: Section[] = [
  { id: 'overview', label: 'Sales Overview', Icon: LayoutDashboard, filters: 'full' },
  { id: 'records', label: 'Sales Records', Icon: ReceiptText, filters: 'full' },
  { id: 'products', label: 'Product Analytics', Icon: Package, filters: 'full' },
  { id: 'sellers', label: 'Seller Analytics', Icon: Users, filters: 'full' },
  { id: 'comparison', label: 'Sales Comparison', Icon: GitCompareArrows, filters: 'full' },
  { id: 'inventory', label: 'Inventory Management', Icon: Boxes, filters: 'none' },
  { id: 'reports', label: 'Reports & Export', Icon: FileSpreadsheet, filters: 'full' },
  { id: 'sheets', label: 'Google Sheets Integration', Icon: Sheet, filters: 'none' },
];

type Props = {
  onBack: () => void;
};

function SectionBody({ id, onDirtyChange }: { id: SectionId; onDirtyChange: (dirty: boolean) => void }) {
  switch (id) {
    case 'overview':
      return <SalesOverview />;
    case 'records':
      return <SalesRecords />;
    case 'products':
      return <ProductAnalytics />;
    case 'sellers':
      return <SellerAnalytics />;
    case 'comparison':
      return <SalesComparison />;
    case 'inventory':
      return <InventoryManagement onDirtyChange={onDirtyChange} />;
    case 'reports':
      return <ReportsExport />;
    case 'sheets':
      return <GoogleSheetsSettings />;
    default:
      return null;
  }
}

function SectionNav({ active, onSelect }: { active: SectionId; onSelect: (id: SectionId) => void }) {
  return (
    <nav aria-label="Business Management sections" className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
      <ul className="flex gap-2 lg:flex-col lg:gap-1">
        {SECTIONS.map(({ id, label, Icon }) => {
          const isActive = id === active;
          return (
            <li key={id} className="shrink-0">
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelect(id)}
                className={`flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-brand-50 hover:text-brand-800 lg:bg-transparent lg:ring-0'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function BusinessSuite({ onBack }: Props) {
  const { status, error, isRefreshing, loadedAt, reload } = useBusinessData();
  const { params, navigate } = useAdminRoute();
  const [hasUnsaved, setUnsaved] = useState(false);
  const section = SECTIONS.find((s) => s.id === params.get('section')) ?? SECTIONS[0];
  const active = section.id;

  const handleDirty = useCallback((dirty: boolean) => setUnsaved(dirty), []);
  const confirmLeave = () => !hasUnsaved || window.confirm('You have unsaved stock changes. Leave and discard them?');

  const handleSelect = (id: SectionId) => {
    if (id === active || !confirmLeave()) return;
    setUnsaved(false);
    navigate('business', { section: id });
  };
  const handleBack = () => {
    if (confirmLeave()) onBack();
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          <button type="button" onClick={handleBack} className="rounded-lg p-2 text-gray-600 hover:bg-gray-100" aria-label="Back to dashboard">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-700">Business Management</p>
            <h1 className="truncate text-lg font-bold text-gray-900">{section.label}</h1>
          </div>
          <div className="hidden text-right text-xs text-gray-600 sm:block">
            {loadedAt ? <>Updated {manilaDateTime(loadedAt.toISOString())}</> : 'Loading…'}
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            disabled={isRefreshing}
            className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 disabled:opacity-50"
            aria-label="Refresh data"
          >
            <RefreshCw className={`h-5 w-5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-4 px-4 py-4 lg:grid-cols-[230px_minmax(0,1fr)] lg:py-6">
        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <SectionNav active={active} onSelect={handleSelect} />
          <p className="mt-4 hidden items-center gap-1.5 px-3 text-[11px] text-gray-600 lg:flex">
            <BarChart3 className="h-3.5 w-3.5" aria-hidden /> All times in Manila (UTC+8)
          </p>
        </aside>

        <main className="min-w-0 space-y-4">
          {section.filters !== 'none' && status !== 'loading' && <FilterBar showDateOnly={section.filters === 'date'} />}
          {status === 'loading' && <LoadingBlock label="Loading orders and catalog…" />}
          {status === 'error' && <ErrorBanner message={`Could not load business data: ${error ?? 'unknown error'}`} onRetry={() => void reload()} />}
          {status === 'ready' && <SectionBody id={active} onDirtyChange={handleDirty} />}
        </main>
      </div>
    </div>
  );
}

export default BusinessSuite;
