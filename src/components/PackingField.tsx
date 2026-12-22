import { label, type Rate } from '../lib/packaging';

export const inputStyle =
  'min-w-0 max-w-full rounded-lg border border-gray-300 bg-white px-2 py-2 min-h-[42px] text-sm font-medium text-gray-900 placeholder:text-gray-700 placeholder:opacity-100 focus:ring-2 focus:ring-brand-500';
export const action =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 min-h-[42px] text-sm font-semibold text-white hover:bg-brand-700 disabled:bg-gray-200 disabled:text-gray-800 disabled:cursor-not-allowed';
export const link = 'text-sm font-semibold text-brand-800 py-2 hover:underline disabled:text-gray-600 disabled:cursor-not-allowed';
export function PackingField({
  name,
  value,
  types,
  onChange,
  empty = 'Choose type',
}: {
  name: string;
  value: string;
  types: string[];
  onChange: (value: string) => void;
  empty?: string;
}) {
  return (
    <select
      aria-label={name + ' packaging'}
      className={inputStyle}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{empty}</option>
      {types.map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  );
}
export function Minimum({
  name,
  value,
  rates,
  onChange,
}: {
  name: string;
  value?: string;
  rates: Rate[];
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={name + ' minimum'}
      className={inputStyle}
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">No extra minimum</option>
      {rates.map(label).map((n) => (
        <option key={n}>{n}</option>
      ))}
    </select>
  );
}
