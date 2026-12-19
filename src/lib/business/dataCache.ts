// In-memory copy of the last orders + catalog load, so moving between the dashboard home and the
// Business Management pages shows data at once and refreshes it in the background
// (stale-while-revalidate). Never persisted: it lives only in this tab and is cleared on logout.
import type { SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import type { CatalogData } from './businessApi';

export interface CachedBusinessData {
  orders: SalesOrder[];
  catalog: CatalogData;
  loadedAt: Date;
}

/** Data younger than this is shown without an immediate reload. */
export const FRESH_FOR_MS = 60_000;

let cached: CachedBusinessData | null = null;

export const readBusinessCache = (): CachedBusinessData | null => cached;

export function writeBusinessCache(data: CachedBusinessData): void {
  cached = data;
}

export function clearBusinessCache(): void {
  cached = null;
}

export const isFresh = (data: CachedBusinessData, now: number = Date.now()): boolean =>
  now - data.loadedAt.getTime() < FRESH_FOR_MS;
