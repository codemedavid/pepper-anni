// "Business Management" group on the admin dashboard home (Module 14). It only appears when the
// server reports the suite enabled for this store, so other deployments of the codebase see nothing.
import type { LucideIcon } from 'lucide-react';
import { Boxes, FileSpreadsheet, GitCompareArrows, LayoutDashboard, Package, ReceiptText, Sheet, Users } from 'lucide-react';
import type { SectionId } from './BusinessSuite';
import { useSuiteAvailability, type SuiteAvailability } from './useSuiteAvailability';

const ENTRIES: { id: SectionId; label: string; hint: string; Icon: LucideIcon }[] = [
  { id: 'overview', label: 'Sales Overview', hint: 'KPIs, charts & trends', Icon: LayoutDashboard },
  { id: 'records', label: 'Sales Records', hint: 'Every order & item', Icon: ReceiptText },
  { id: 'products', label: 'Product Analytics', hint: 'Units, revenue, rankings', Icon: Package },
  { id: 'sellers', label: 'Seller Analytics', hint: 'Performance by seller', Icon: Users },
  { id: 'comparison', label: 'Sales Comparison', hint: 'Period vs period', Icon: GitCompareArrows },
  { id: 'inventory', label: 'Inventory Management', hint: 'Bulk stock & planning', Icon: Boxes },
  { id: 'reports', label: 'Reports & Export', hint: 'Excel reports', Icon: FileSpreadsheet },
  { id: 'sheets', label: 'Google Sheets', hint: 'Live order sync', Icon: Sheet },
];

type Props = {
  onOpen: (section: SectionId) => void;
  /** Already-known availability (the dashboard home checks once for several widgets). */
  availability?: SuiteAvailability;
};

export function BusinessSuiteLauncher({ onOpen, availability: known }: Props) {
  const own = useSuiteAvailability(known !== undefined);
  const availability = known ?? own;

  if (availability === 'checking' || availability === 'hidden') return null;

  return (
    <section aria-labelledby="business-management-heading" className="space-y-4">
      <div>
        <h2 id="business-management-heading" className="font-heading text-xl font-bold text-gray-900">
          Business Management
        </h2>
        <p className="text-sm text-gray-600">Sales, inventory, sellers, reports and Google Sheets in one place.</p>
      </div>
      {availability === 'rotate' ? (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Change the admin password (Settings) to unlock sales records and customer data.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 rounded-2xl border border-gray-200 bg-white p-2 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
          {ENTRIES.map(({ id, label, hint, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onOpen(id)}
              className="group flex items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-brand-50/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 transition-colors group-hover:bg-brand-600 group-hover:text-white">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-gray-900">{label}</span>
                <span className="block truncate text-xs text-gray-600">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export default BusinessSuiteLauncher;
