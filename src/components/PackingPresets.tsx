import { useState } from 'react';
import { pair, complete, cleanName, validName, type Settings } from '../lib/packaging';
import { action, inputStyle, Minimum } from './PackingField';

export default function PackingPresets({
  settings,
  update,
}: {
  settings: Settings;
  update: (s: Settings) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { types, minimums, rates } = settings;
  return (
    <div className="space-y-4">
      <h2 className="text-charcoal-900 font-bold text-lg">Packing types</h2>
      <p className="text-sm text-gray-800">
        Group items that take up the same space. Set a minimum if an item needs a bigger package even when
        ordered alone.
      </p>
      {types.map((t) => (
        <div key={t} className="flex items-center justify-between flex-wrap gap-2 border-t pt-3">
          <div>
            <strong className="break-all">{t}</strong>
            {t !== pair &&
              t !== complete &&
              types.length > 1 &&
              !Object.values(settings.assignments).includes(t) &&
              !rates.some((r) => r.fits.some((row) => row[t])) && (
                <button
                  className="block text-sm text-brand-800 py-1"
                  onClick={() => {
                    const next = { ...minimums };
                    delete next[t];
                    update({
                      ...settings,
                      types: types.filter((k) => k !== t),
                      minimums: next,
                      rates: rates.map((r) => ({
                        ...r,
                        fits: r.fits.map((row) => {
                          const f = { ...row };
                          delete f[t];
                          return f;
                        }),
                      })),
                    });
                  }}
                >
                  Remove unused type
                </button>
              )}
          </div>
          <label className="grid gap-1 text-sm">
            Minimum package
            <Minimum
              name={t}
              value={minimums[t]}
              rates={rates}
              onChange={(v) => update({ ...settings, minimums: { ...minimums, [t]: v } })}
            />
          </label>
        </div>
      ))}
      <form
        className="rounded-xl bg-brand-50 p-4 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const type = cleanName(name);
          if (!validName(type)) return setError('Enter a packing type name.');
          if (types.some((t) => t.toLowerCase() === type.toLowerCase()))
            return setError('This type already exists.');
          update({ ...settings, types: [...types, type] });
          setError('');
          setName('');
        }}
      >
        <h3 className="text-charcoal-900 font-semibold">Create a preset</h3>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Preset name"
            className={inputStyle + ' flex-1'}
            maxLength={48}
            value={name}
            placeholder="e.g. Travel case"
            onChange={(e) => setName(e.target.value)}
          />
          <button className={action}>Add preset</button>
        </div>
        <p className="text-sm">Next, enter how many fit in each package under What fits.</p>
        {error && <p role="alert">{error}</p>}
      </form>
    </div>
  );
}
