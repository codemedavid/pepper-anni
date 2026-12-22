// Admin dashboard home: greeting + main actions, catalog at a glance, live sales snapshot (Pepper Ani
// suite only), Business Management shortcuts, and every tool grouped and searchable.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ExternalLink, LogOut, Package, Plus, ShoppingCart } from 'lucide-react';
import { MONTHS, WEEKDAYS } from '../../lib/business/dateRanges';
import { manilaParts } from '../../../supabase/functions/_shared/salesCore';
import { BusinessDataProvider } from '../business/BusinessDataContext';
import type { SectionId } from '../business/BusinessSuite';
import { BusinessSuiteLauncher } from '../business/BusinessSuiteLauncher';
import { DashboardSnapshot } from '../business/DashboardSnapshot';
import { useSuiteAvailability } from '../business/useSuiteAvailability';
import { AdminNavGroups } from './AdminNavGroups';
import type { AdminTarget } from './adminNav';

export interface CatalogStats {
  products: number;
  available: number;
  featured: number;
  categories: number;
}

type Props = {
  stats: CatalogStats;
  onSelect: (target: AdminTarget) => void;
  onOpenBusiness: (section: SectionId) => void;
  onLogout: () => void;
};

function greeting(now: Date): { hello: string; date: string } {
  const p = manilaParts(now);
  if (!p) return { hello: 'Welcome back', date: '' };
  const hello = p.hour < 12 ? 'Good morning' : p.hour < 18 ? 'Good afternoon' : 'Good evening';
  return { hello, date: `${WEEKDAYS[p.weekday]}, ${MONTHS[p.month - 1]} ${p.day}, ${p.year}` };
}

function AdminHeader({ onLogout }: { onLogout: () => void }) {
  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="Pepper Ani" className="h-10 w-auto object-contain" width={40} height={40} />
          <span className="rounded-full border border-gray-300 bg-gray-50 px-2 py-0.5 text-xs font-semibold tracking-wide text-gray-700">
            ADMIN
          </span>
        </div>
        <nav aria-label="Account" className="flex items-center gap-2">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100 hover:text-gray-900 sm:inline-flex"
          >
            View website <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-gray-800"
          >
            <LogOut className="h-4 w-4" aria-hidden /> Logout
          </button>
        </nav>
      </div>
    </header>
  );
}

function Stat({ label, value, onClick }: { label: string; value: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start rounded-xl px-4 py-3 text-left transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    >
      <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">{label}</span>
      <span className="text-2xl font-bold tabular-nums text-gray-900">{value}</span>
    </button>
  );
}

function ActionButton({ children, onClick, primary = false }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  const cls = primary
    ? 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm'
    : 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 shadow-sm';
  return (
    <button type="button" onClick={onClick} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${cls}`}>
      {children}
    </button>
  );
}

export function AdminHome({ stats, onSelect, onOpenBusiness, onLogout }: Props) {
  const [{ hello, date }] = useState(() => greeting(new Date()));
  const availability = useSuiteAvailability();

  return (
    <div className="min-h-screen bg-gray-50">
      <AdminHeader onLogout={onLogout} />
      <main className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6 lg:px-8">
        <section aria-labelledby="admin-welcome" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-brand-700">{date}</p>
              <h1 id="admin-welcome" className="font-heading text-3xl font-bold text-gray-900 sm:text-4xl">{hello}</h1>
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton onClick={() => onSelect('packaging')}>
                <Package className="h-4 w-4" aria-hidden /> Packaging
              </ActionButton>
              <ActionButton onClick={() => onSelect('orders')}>
                <ShoppingCart className="h-4 w-4" aria-hidden /> Orders
              </ActionButton>
              <ActionButton primary onClick={() => onSelect('add-product')}>
                <Plus className="h-4 w-4" aria-hidden /> Add product
              </ActionButton>
            </div>
          </div>
          <div className="grid grid-cols-2 divide-gray-200 rounded-2xl border border-gray-200 bg-white shadow-sm sm:grid-cols-4 sm:divide-x">
            <Stat label="Products" value={stats.products} onClick={() => onSelect('products')} />
            <Stat label="Available" value={stats.available} onClick={() => onSelect('products')} />
            <Stat label="Featured" value={stats.featured} onClick={() => onSelect('products')} />
            <Stat label="Categories" value={stats.categories} onClick={() => onSelect('categories')} />
          </div>
        </section>

        {availability === 'enabled' && (
          <BusinessDataProvider>
            <DashboardSnapshot onOpenSection={onOpenBusiness} onOpenOrders={() => onSelect('orders')} />
          </BusinessDataProvider>
        )}

        <BusinessSuiteLauncher availability={availability} onOpen={onOpenBusiness} />

        <AdminNavGroups onSelect={onSelect} />
      </main>
    </div>
  );
}

export default AdminHome;
