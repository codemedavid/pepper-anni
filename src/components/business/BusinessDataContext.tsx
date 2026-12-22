// Loads the real catalog + orders once (via the admin-only edge function) and shares them, together with
// the date range and filters, with every Business Management page. Analytics, tables and exports all
// read from here, so a filter applies consistently everywhere.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import { errorText, fetchAllOrders, fetchCatalog, type CatalogData } from '../../lib/business/businessApi';
import { isFresh, readBusinessCache, writeBusinessCache } from '../../lib/business/dataCache';
import { growthBaseline, resolveRange, type DateRange, type GrowthBaseline, type RangeSelection } from '../../lib/business/dateRanges';
import {
  EMPTY_FILTERS,
  UNATTRIBUTED_ID,
  applyFilters,
  buildSkus,
  indexSkus,
  withinRange,
  type SalesFilters,
  type ScopedOrder,
  type Sku,
  type SkuIndex,
} from '../../lib/business/salesAnalytics';
import { skuLabel } from './format';

const STATE_KEY = 'pa_bsuite_filters';
const AUTO_REFRESH_MS = 120_000;

type Status = 'loading' | 'ready' | 'error';

export interface BusinessData {
  status: Status;
  error: string | null;
  isRefreshing: boolean;
  loadedAt: Date | null;
  orders: SalesOrder[];
  catalog: CatalogData;
  skus: Sku[];
  index: SkuIndex;
  reload: () => Promise<void>;
  selection: RangeSelection;
  setSelection: (s: RangeSelection) => void;
  filters: SalesFilters;
  setFilters: (f: SalesFilters) => void;
  resetFilters: () => void;
  now: Date;
  range: DateRange;
  baseline: GrowthBaseline;
  /** Orders matching the filters (all dates). */
  filtered: ScopedOrder[];
  /** `filtered` within the selected range. */
  inRange: ScopedOrder[];
  /** `filtered` within the comparison baseline, or null for "All time". */
  previous: ScopedOrder[] | null;
  filterSummary: string[];
}

const EMPTY_CATALOG: CatalogData = { products: [], categories: [], sellers: [] };
const Ctx = createContext<BusinessData | null>(null);

interface Persisted {
  selection: RangeSelection;
  filters: SalesFilters;
}

function loadPersisted(): Persisted {
  try {
    const raw = sessionStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Persisted>;
      return {
        selection: parsed.selection?.preset ? parsed.selection : { preset: 'this_month' },
        filters: { ...EMPTY_FILTERS, ...(parsed.filters ?? {}) },
      };
    }
  } catch {
    /* ignore corrupt state */
  }
  return { selection: { preset: 'this_month' }, filters: EMPTY_FILTERS };
}

function describeFilters(f: SalesFilters, data: { catalog: CatalogData; skus: Sku[] }): string[] {
  const out: string[] = [];
  const product = data.catalog.products.find((p) => p.id === f.productId);
  const sku = data.skus.find((s) => s.key === f.skuKey);
  const category = data.catalog.categories.find((c) => c.id === f.categoryId);
  const seller = data.catalog.sellers.find((s) => s.id === f.sellerId);
  if (product) out.push(`Product: ${product.name}`);
  if (sku) out.push(`Variant: ${skuLabel(sku.productName, sku.variationName)}`);
  if (category) out.push(`Category: ${category.name}`);
  if (f.sellerId) out.push(`Seller: ${f.sellerId === UNATTRIBUTED_ID ? 'Unattributed' : (seller?.name ?? 'Unknown')}`);
  if (f.paymentMethod) out.push(`Payment method: ${f.paymentMethod}`);
  if (f.paymentStatus) out.push(`Payment status: ${f.paymentStatus}`);
  if (f.orderStatus) out.push(`Order status: ${f.orderStatus}`);
  if (f.customer) out.push(`Customer: ${f.customer}`);
  if (f.orderQuery) out.push(`Order ID: ${f.orderQuery}`);
  return out;
}

function useServerData() {
  // Start from the last load in this tab (if any) so switching pages never flashes a spinner.
  const [initial] = useState(readBusinessCache);
  const [status, setStatus] = useState<Status>(initial ? 'ready' : 'loading');
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setRefreshing] = useState(false);
  const [loadedAt, setLoadedAt] = useState<Date | null>(initial?.loadedAt ?? null);
  const [orders, setOrders] = useState<SalesOrder[]>(initial?.orders ?? []);
  const [catalog, setCatalog] = useState<CatalogData>(initial?.catalog ?? EMPTY_CATALOG);
  const mounted = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const queued = useRef<Promise<void> | null>(null);

  const fetchOnce = useCallback(async () => {
    if (!mounted.current) return;
    setRefreshing(true);
    try {
      const [cat, ord] = await Promise.all([fetchCatalog(), fetchAllOrders()]);
      if (!mounted.current) return;
      const at = new Date();
      writeBusinessCache({ orders: ord, catalog: cat, loadedAt: at });
      setCatalog(cat);
      setOrders(ord);
      setLoadedAt(at);
      setError(null);
      setStatus('ready');
    } catch (e) {
      setError(errorText(e));
      setStatus((s) => (s === 'ready' ? 'ready' : 'error'));
    } finally {
      setRefreshing(false);
    }
  }, []);

  /**
   * Loads fresh data. A call made while a load is running waits for it and then loads AGAIN, so a caller
   * that just changed data (e.g. saved stock) never gets the older in-flight result.
   */
  const reload = useCallback((): Promise<void> => {
    const start = (): Promise<void> => {
      const run = fetchOnce().finally(() => {
        if (inFlight.current === run) inFlight.current = null;
      });
      inFlight.current = run;
      return run;
    };
    if (!inFlight.current) return start();
    if (!queued.current) {
      queued.current = inFlight.current.then(() => {
        queued.current = null;
        return start();
      });
    }
    return queued.current;
  }, [fetchOnce]);

  useEffect(() => {
    mounted.current = true;
    const cached = readBusinessCache();
    if (!cached || !isFresh(cached)) void reload();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, AUTO_REFRESH_MS);
    return () => {
      mounted.current = false;
      window.clearInterval(id);
    };
  }, [reload]);

  return { status, error, isRefreshing, loadedAt, orders, catalog, reload };
}

export function BusinessDataProvider({ children }: { children: ReactNode }) {
  const server = useServerData();
  const [persisted] = useState(loadPersisted);
  const [selection, setSelection] = useState<RangeSelection>(persisted.selection);
  const [filters, setFilters] = useState<SalesFilters>(persisted.filters);

  useEffect(() => {
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify({ selection, filters }));
    } catch {
      /* storage unavailable */
    }
  }, [selection, filters]);

  const skus = useMemo(() => buildSkus(server.catalog.products, server.catalog.categories), [server.catalog]);
  const index = useMemo(() => indexSkus(skus), [skus]);
  // "now" moves forward on every reload so "Today" / "This week" stay current.
  const now = useMemo(() => server.loadedAt ?? new Date(), [server.loadedAt]);
  const range = useMemo(() => resolveRange(selection, now), [selection, now]);
  const baseline = useMemo(() => growthBaseline(selection, now), [selection, now]);
  const filtered = useMemo(() => applyFilters(server.orders, filters, index), [server.orders, filters, index]);
  const inRange = useMemo(() => withinRange(filtered, range), [filtered, range]);
  const previous = useMemo(
    () => (baseline.previous ? withinRange(filtered, baseline.previous) : null),
    [filtered, baseline],
  );
  const filterSummary = useMemo(
    () => describeFilters(filters, { catalog: server.catalog, skus }),
    [filters, server.catalog, skus],
  );
  const resetFilters = useCallback(() => setFilters(EMPTY_FILTERS), []);

  const value: BusinessData = {
    ...server,
    skus,
    index,
    selection,
    setSelection,
    filters,
    setFilters,
    resetFilters,
    now,
    range,
    baseline,
    filtered,
    inRange,
    previous,
    filterSummary,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useBusinessData(): BusinessData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBusinessData must be used inside BusinessDataProvider');
  return v;
}
