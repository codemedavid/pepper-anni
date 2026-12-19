// Display formatting for the Business Management suite (Philippine peso, Manila time).
import { formatManilaDateTime } from '../../../supabase/functions/_shared/salesCore';

const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 });
const pesoCompactFmt = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const numFmt = new Intl.NumberFormat('en-PH');
const decFmt = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1 });

const finite = (n: number) => (Number.isFinite(n) ? n : 0);

export const peso = (n: number): string => pesoFmt.format(finite(n));
export const pesoCompact = (n: number): string => (Math.abs(n) >= 100_000 ? pesoCompactFmt.format(n) : peso(n));
export const num = (n: number): string => numFmt.format(finite(n));
export const dec = (n: number | null): string => (n === null || !Number.isFinite(n) ? '—' : decFmt.format(n));
export const pct = (ratio: number): string => `${(finite(ratio) * 100).toFixed(1)}%`;
export const signedPct = (p: number | null): string => (p === null ? '—' : `${p > 0 ? '+' : ''}${p.toFixed(1)}%`);

export const signed = (n: number, f: (x: number) => string = num): string =>
  n > 0 ? `+${f(n)}` : n < 0 ? `−${f(Math.abs(n))}` : f(0);

export const manilaDateTime = (iso: string | null | undefined): string => (iso ? formatManilaDateTime(iso) : '—');

export const titleCase = (s: string): string =>
  s
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

export const skuLabel = (productName: string, variationName: string | null): string =>
  variationName ? `${productName} · ${variationName}` : productName;
