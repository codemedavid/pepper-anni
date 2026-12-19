// Date ranges and time buckets for the Business Suite, all in Asia/Manila business time.
// Ranges are half-open: [start, end). Pure functions: "now" is always passed in.
import {
  MS_PER_DAY,
  manilaDayKey,
  manilaMidnight,
  manilaParts,
  parseManilaDay,
} from '../../../supabase/functions/_shared/salesCore';

export type RangePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'last_30_days'
  | 'last_90_days'
  | 'all_time'
  | 'custom';

export interface DateRange {
  start: Date;
  end: Date;
}

export interface RangeSelection {
  preset: RangePreset;
  /** 'YYYY-MM-DD' inclusive bounds, only used when preset === 'custom'. */
  customStart?: string;
  customEnd?: string;
}

export type Granularity = 'day' | 'week' | 'month' | 'year';

/** Business weeks start on Monday. */
export const WEEK_STARTS_ON = 1;
/** Earliest instant used for "All time". */
export const ALL_TIME_START = manilaMidnight(2020, 1, 1);

export const PRESET_LABELS: Record<RangePreset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This week',
  last_week: 'Last week',
  this_month: 'This month',
  last_month: 'Last month',
  this_year: 'This year',
  last_year: 'Last year',
  last_30_days: 'Last 30 days',
  last_90_days: 'Last 90 days',
  all_time: 'All time',
  custom: 'Custom range',
};

const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * MS_PER_DAY);

function todayStart(now: Date): Date {
  const p = manilaParts(now);
  if (!p) return manilaMidnight(1970, 1, 1);
  return manilaMidnight(p.year, p.month, p.day);
}

function weekStart(now: Date): Date {
  const p = manilaParts(now);
  const start = todayStart(now);
  if (!p) return start;
  const offset = (p.weekday - WEEK_STARTS_ON + 7) % 7;
  return addDays(start, -offset);
}

/** Resolves a selection to a concrete range. Custom ranges with bad input fall back to today. */
export function resolveRange(sel: RangeSelection, now: Date): DateRange {
  const today = todayStart(now);
  const p = manilaParts(now) ?? { year: 1970, month: 1 };
  switch (sel.preset) {
    case 'today':
      return { start: today, end: addDays(today, 1) };
    case 'yesterday':
      return { start: addDays(today, -1), end: today };
    case 'this_week': {
      const ws = weekStart(now);
      return { start: ws, end: addDays(ws, 7) };
    }
    case 'last_week': {
      const ws = weekStart(now);
      return { start: addDays(ws, -7), end: ws };
    }
    case 'this_month':
      return { start: manilaMidnight(p.year, p.month, 1), end: manilaMidnight(p.year, p.month + 1, 1) };
    case 'last_month':
      return { start: manilaMidnight(p.year, p.month - 1, 1), end: manilaMidnight(p.year, p.month, 1) };
    case 'this_year':
      return { start: manilaMidnight(p.year, 1, 1), end: manilaMidnight(p.year + 1, 1, 1) };
    case 'last_year':
      return { start: manilaMidnight(p.year - 1, 1, 1), end: manilaMidnight(p.year, 1, 1) };
    case 'last_30_days':
      return { start: addDays(today, -29), end: addDays(today, 1) };
    case 'last_90_days':
      return { start: addDays(today, -89), end: addDays(today, 1) };
    case 'all_time':
      return { start: ALL_TIME_START, end: addDays(today, 1) };
    case 'custom': {
      const s = sel.customStart ? parseManilaDay(sel.customStart) : null;
      const e = sel.customEnd ? parseManilaDay(sel.customEnd) : null;
      if (!s || !e) return { start: today, end: addDays(today, 1) };
      const [a, b] = s.getTime() <= e.getTime() ? [s, e] : [e, s];
      return { start: a, end: addDays(b, 1) }; // end day is inclusive for the user
    }
    default:
      return { start: today, end: addDays(today, 1) };
  }
}

/** The equally long period immediately before `range` (used for growth %). */
export function previousRange(range: DateRange): DateRange {
  const len = range.end.getTime() - range.start.getTime();
  return { start: new Date(range.start.getTime() - len), end: new Date(range.start.getTime()) };
}

/** Clips a range so it ends no later than `now` (a period "to date"). */
export function clipToNow(range: DateRange, now: Date): DateRange {
  if (now.getTime() >= range.end.getTime()) return range;
  if (now.getTime() <= range.start.getTime()) return { start: range.start, end: range.start };
  return { start: range.start, end: now };
}

export function rangeDays(range: DateRange): number {
  return Math.max(0, (range.end.getTime() - range.start.getTime()) / MS_PER_DAY);
}

export function inRange(iso: string, range: DateRange): boolean {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t >= range.start.getTime() && t < range.end.getTime();
}

/** Human label like "Dec 1 – Dec 7, 2026" (inclusive end). */
export function formatRange(range: DateRange): string {
  const startKey = manilaDayKey(range.start);
  const endKey = manilaDayKey(new Date(Math.max(range.start.getTime(), range.end.getTime() - 1)));
  const fmt = (key: string, withYear: boolean) => {
    const [y, m, d] = key.split('-').map(Number);
    return `${MONTHS[m - 1] ?? ''} ${d}${withYear ? `, ${y}` : ''}`;
  };
  if (!startKey) return '';
  if (startKey === endKey) return fmt(startKey, true);
  const sameYear = startKey.slice(0, 4) === endKey.slice(0, 4);
  return `${fmt(startKey, !sameYear)} – ${fmt(endKey, true)}`;
}

// ---------------------------------------------------------------------------
// Comparison periods (Module 4)
// ---------------------------------------------------------------------------

export type ComparisonKind = 'week' | 'month' | 'year' | 'custom';

export interface ComparisonPeriods {
  current: DateRange;
  previous: DateRange;
  currentLabel: string;
  previousLabel: string;
}

/**
 * Builds "this X vs last X". With `toDate` (like-for-like), the current period is clipped to now and
 * the previous period is clipped to the same elapsed length, so a half-finished week is not compared
 * against a full one.
 */
export function comparisonPeriods(
  kind: Exclude<ComparisonKind, 'custom'>,
  now: Date,
  toDate: boolean,
): ComparisonPeriods {
  const [curPreset, prevPreset] = (
    {
      week: ['this_week', 'last_week'],
      month: ['this_month', 'last_month'],
      year: ['this_year', 'last_year'],
    } as const
  )[kind];
  let current = resolveRange({ preset: curPreset }, now);
  let previous = resolveRange({ preset: prevPreset }, now);
  if (toDate) {
    current = clipToNow(current, now);
    const elapsed = current.end.getTime() - current.start.getTime();
    previous = { start: previous.start, end: new Date(Math.min(previous.end.getTime(), previous.start.getTime() + elapsed)) };
  }
  return {
    current,
    previous,
    currentLabel: `${PRESET_LABELS[curPreset]}${toDate ? ' (to date)' : ''}`,
    previousLabel: `${PRESET_LABELS[prevPreset]}${toDate ? ' (same days)' : ''}`,
  };
}

// ---------------------------------------------------------------------------
// Buckets
// ---------------------------------------------------------------------------

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Start instant (Manila) of the bucket containing `input`. */
export function bucketStart(input: Date | string, g: Granularity): Date {
  const p = manilaParts(input);
  if (!p) return new Date(NaN);
  switch (g) {
    case 'year':
      return manilaMidnight(p.year, 1, 1);
    case 'month':
      return manilaMidnight(p.year, p.month, 1);
    case 'week': {
      const day = manilaMidnight(p.year, p.month, p.day);
      return addDays(day, -((p.weekday - WEEK_STARTS_ON + 7) % 7));
    }
    case 'day':
    default:
      return manilaMidnight(p.year, p.month, p.day);
  }
}

export function nextBucket(start: Date, g: Granularity): Date {
  const p = manilaParts(start);
  if (!p) return new Date(NaN);
  switch (g) {
    case 'year':
      return manilaMidnight(p.year + 1, 1, 1);
    case 'month':
      return manilaMidnight(p.year, p.month + 1, 1);
    case 'week':
      return addDays(start, 7);
    case 'day':
    default:
      return addDays(start, 1);
  }
}

export function bucketKey(input: Date | string, g: Granularity): string {
  return manilaDayKey(bucketStart(input, g));
}

export function bucketLabel(start: Date, g: Granularity): string {
  const p = manilaParts(start);
  if (!p) return '';
  const mon = MONTHS[p.month - 1];
  switch (g) {
    case 'year':
      return String(p.year);
    case 'month':
      return `${mon} ${p.year}`;
    case 'week':
      return `Wk of ${mon} ${p.day}`;
    case 'day':
    default:
      return `${mon} ${p.day}`;
  }
}

export interface Bucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

const MAX_BUCKETS = 2000;
const GRANULARITY_ORDER: Granularity[] = ['day', 'week', 'month', 'year'];
const APPROX_DAYS: Record<Granularity, number> = { day: 1, week: 7, month: 28, year: 365 };

/**
 * The requested granularity, coarsened just enough that the range fits in MAX_BUCKETS. Charts never
 * silently drop periods (e.g. "Daily" over "All time" becomes weekly instead of losing recent days).
 */
export function fitGranularity(range: DateRange, g: Granularity): Granularity {
  const days = Math.max(1, rangeDays(range));
  const from = GRANULARITY_ORDER.indexOf(g);
  return GRANULARITY_ORDER.slice(from).find((c) => days / APPROX_DAYS[c] + 2 <= MAX_BUCKETS) ?? 'year';
}

/** Contiguous, zero-fillable buckets covering [range.start, range.end). */
export function buildBuckets(range: DateRange, requested: Granularity): Bucket[] {
  const out: Bucket[] = [];
  if (!(range.end.getTime() > range.start.getTime())) return out;
  const g = fitGranularity(range, requested);
  let cursor = bucketStart(range.start, g);
  while (cursor.getTime() < range.end.getTime() && out.length < MAX_BUCKETS) {
    const next = nextBucket(cursor, g);
    out.push({ key: manilaDayKey(cursor), label: bucketLabel(cursor, g), start: cursor, end: next });
    cursor = next;
  }
  return out;
}

/** Sensible default granularity for a range length. */
export function autoGranularity(range: DateRange): Granularity {
  const days = rangeDays(range);
  if (days <= 45) return 'day';
  if (days <= 200) return 'week';
  if (days <= 1100) return 'month';
  return 'year';
}

// ---------------------------------------------------------------------------
// Growth baseline for the selected period (Module 1 "sales growth %")
// ---------------------------------------------------------------------------

export interface GrowthBaseline {
  /** The selected period, clipped to now so unfinished periods compare like-for-like. */
  current: DateRange;
  /** null for "All time" (there is nothing before it to compare with). */
  previous: DateRange | null;
  label: string;
}

const shiftDays = (r: DateRange, days: number): DateRange => ({ start: addDays(r.start, days), end: addDays(r.end, days) });

function calendarMonthBefore(start: Date): DateRange {
  const p = manilaParts(start) ?? { year: 1970, month: 1 };
  return { start: manilaMidnight(p.year, p.month - 1, 1), end: manilaMidnight(p.year, p.month, 1) };
}

function calendarYearBefore(start: Date): DateRange {
  const p = manilaParts(start) ?? { year: 1970 };
  return { start: manilaMidnight(p.year - 1, 1, 1), end: manilaMidnight(p.year, 1, 1) };
}

/** What the selected period is compared against for growth figures. */
export function growthBaseline(sel: RangeSelection, now: Date): GrowthBaseline {
  const range = resolveRange(sel, now);
  switch (sel.preset) {
    case 'today': {
      const current = clipToNow(range, now);
      return { current, previous: shiftDays(current, -1), label: 'vs yesterday (same time)' };
    }
    case 'yesterday':
      return { current: range, previous: shiftDays(range, -1), label: 'vs the day before' };
    case 'this_week':
    case 'this_month':
    case 'this_year': {
      const kind = sel.preset === 'this_week' ? 'week' : sel.preset === 'this_month' ? 'month' : 'year';
      const c = comparisonPeriods(kind, now, true);
      return { current: c.current, previous: c.previous, label: `vs ${c.previousLabel.toLowerCase()}` };
    }
    case 'last_week':
      return { current: range, previous: shiftDays(range, -7), label: 'vs the week before' };
    case 'last_month':
      return { current: range, previous: calendarMonthBefore(range.start), label: 'vs the month before' };
    case 'last_year':
      return { current: range, previous: calendarYearBefore(range.start), label: 'vs the year before' };
    case 'all_time':
      return { current: clipToNow(range, now), previous: null, label: '' };
    default: {
      const current = clipToNow(range, now);
      const days = Math.max(1, Math.round(rangeDays(current)));
      return { current, previous: previousRange(current), label: `vs previous ${days} day${days === 1 ? '' : 's'}` };
    }
  }
}
