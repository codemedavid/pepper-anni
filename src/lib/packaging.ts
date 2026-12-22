export const regions = ['NCR', 'Luzon', 'Visayas', 'Mindanao'];
export const pair = 'Vial + BAC water';
export const complete = 'Complete set';
export type Parcel = 'pouch' | 'box';
export type Load = Record<string, number>;
export type Rate = {
  name: string;
  kind: Parcel;
  fees: (number | null)[];
  fits: Load[];
};
export type Settings = {
  types: string[];
  assignments: Record<string, string>;
  minimums: Record<string, string>;
  rates: Rate[];
  converted?: boolean;
};
export const label = (r: Rate) => r.name + ' ' + r.kind;
export const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ');
export const validNumber = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min && n <= 99999;
export const validName = (name: string) =>
  !!name &&
  name.length <= 48 &&
  name === cleanName(name) &&
  !Object.prototype.hasOwnProperty.call(Object.prototype, name);
export const defaults: Settings = {
  types: [pair, complete],
  assignments: {},
  minimums: { [complete]: 'Medium pouch' },
  rates: [
    { kind: 'pouch', name: 'Small', fees: [80, 100, 120, 130], fits: [{ [pair]: 5 }] },
    {
      kind: 'pouch',
      name: 'Medium',
      fees: [95, 150, 170, 180],
      fits: [{ [pair]: 10 }, { [complete]: 1, [pair]: 5 }],
    },
    { kind: 'pouch', name: 'Large', fees: [180, 200, 220, 230], fits: [{ [pair]: 15 }, { [complete]: 3 }] },
    { kind: 'box', name: 'Standard', fees: [205, null, null, null], fits: [{ [complete]: 10 }] },
  ],
};

export function suggestedType(name: string) {
  const n = cleanName(name).toLowerCase();
  if (n === 'complete set') return complete;
  if (/^vial (and|\+|&) bac ?water( only)?$/.test(n)) return pair;
  return '';
}

const key = 'pepperanni.packaging.v2';
type Legacy = {
  points: Record<string, number>;
  assignments: Record<string, number | string>;
  rates: (number[] | (Omit<Rate, 'fits'> & { limit: number }))[];
};
// Preserve the original data separately. Old single-item limits do not tell us
// which combinations can actually be packed together.
function convert(old: Legacy): Settings {
  const weights = { ...old.points };
  const assignments: Record<string, string> = {};
  const custom = new Map<number, string>();
  for (const [id, value] of Object.entries(old.assignments)) {
    if (typeof value === 'number') {
      if (!custom.has(value)) {
        let i = custom.size + 1;
        while (weights['Custom size ' + i]) i++;
        const name = 'Custom size ' + i;
        custom.set(value, name);
        weights[name] = value;
      }
      assignments[id] = custom.get(value)!;
    } else if (value) assignments[id] = value;
  }
  const types = Object.keys(weights);
  const rates = old.rates
    .map((r, i) =>
      Array.isArray(r)
        ? {
            kind: 'pouch' as const,
            name: ['Small', 'Medium', 'Large', 'Extra large'][i],
            limit: r[0],
            fees: r.slice(1),
          }
        : r,
    )
    .sort((a, b) => (a.kind === b.kind ? a.limit - b.limit : a.kind === 'pouch' ? -1 : 1))
    .map(({ kind, name, limit, fees }) => ({
      kind,
      name,
      fees,
      fits: types.filter((t) => weights[t] <= limit).map((t) => ({ [t]: Math.floor(limit / weights[t]) })),
    }));
  const additions = [pair, complete].filter((t) => !types.some((k) => k.toLowerCase() === t.toLowerCase()));
  return { types: [...additions, ...types], assignments, rates, minimums: {}, converted: true };
}

export function validSettings(s: Settings) {
  const unique = (names: string[]) => new Set(names.map((n) => n.toLowerCase())).size === names.length;
  return (
    s.types.length > 0 &&
    s.types.every(validName) &&
    unique(s.types) &&
    s.rates.length > 0 &&
    unique(s.rates.map(label)) &&
    Object.values(s.assignments).every((t) => !t || s.types.includes(t)) &&
    Object.values(s.minimums).every((v) => !v || s.rates.some((r) => label(r) === v)) &&
    s.rates.every(
      (r) =>
        validName(r.name) &&
        ['pouch', 'box'].includes(r.kind) &&
        r.fees.length === regions.length &&
        r.fees.every((f) => f === null || validNumber(f)) &&
        r.fits.every((row) => Object.entries(row).every(([t, n]) => s.types.includes(t) && validNumber(n))),
    )
  );
}
export function readSettings(): Settings {
  const raw = localStorage.getItem(key);
  const old = localStorage.getItem('pepperanni.packaging.v1');
  const s = raw ? JSON.parse(raw) : old ? convert(JSON.parse(old)) : defaults;
  if (!validSettings(s)) throw new Error('Invalid packaging settings');
  return s;
}
export function saveSettings(s: Settings) {
  if (!validSettings(s)) throw new Error('Invalid packaging settings');
  localStorage.setItem(key, JSON.stringify(s));
}

export type TestLine = { type: string; quantity: number; minimum?: string };
export function quote(s: Settings, lines: TestLine[], region: number, kind: Parcel | 'auto' = 'auto') {
  const items: Load = {};
  let first = 0;
  for (const { type, quantity, minimum } of lines) {
    if (!validNumber(quantity)) return { reason: 'Enter whole quantities from 0 to 99,999.' };
    if (!quantity) continue;
    if (!s.types.includes(type)) return { reason: 'Choose a packing type for each item.' };
    items[type] = (items[type] || 0) + quantity;
    for (const floor of [minimum, s.minimums[type]]) {
      if (!floor) continue;
      const index = s.rates.findIndex((r) => label(r) === floor);
      if (index < 0) return { reason: 'Check the minimum package.' };
      first = Math.max(first, index);
    }
  }
  if (!Object.keys(items).length) return { reason: 'Add items to see a shipping estimate.' };
  // A single confirmed combination must fit the entire order. Never add the
  // capacities of independent rows or use a cheaper region as a fallback.
  const rate = s.rates
    .slice(first)
    .find(
      (r) =>
        (kind === 'auto' || r.kind === kind) &&
        r.fits.some((row) => Object.entries(items).every(([t, n]) => (row[t] || 0) >= n)),
    );
  if (!rate) return { reason: 'Manual quote needed. No saved combination fits this order.' };
  const fee = rate.fees[region];
  if (fee == null) return { reason: 'Set the ' + regions[region] + ' fee for ' + label(rate) + '.' };
  return { name: label(rate), fee };
}
