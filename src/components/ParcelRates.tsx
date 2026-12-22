import { useState } from 'react';
import { ArrowDown, ArrowUp, Box, Package, Plus, Trash2 } from 'lucide-react';
import {
  cleanName,
  label,
  regions,
  validName,
  type Parcel,
  type Rate,
  type Settings,
} from '../lib/packaging';
import { action, inputStyle, link } from './PackingField';

type Props = { settings: Settings; update: (rates: Rate[]) => void; prices: boolean };
export default function ParcelRates({ settings, update, prices }: Props) {
  const { rates, types, minimums } = settings;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Parcel>('box');
  const [error, setError] = useState('');
  function edit(index: number, patch: Partial<Rate>) {
    update(rates.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  function move(i: number, j: number) {
    const next = [...rates];
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  }
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-charcoal-900 text-lg font-bold">
          {prices ? 'J&T fees by destination' : 'What fits in each package?'}
        </h2>
        <p className="text-sm text-gray-800 mt-1">
          {prices
            ? 'Enter whole pesos. Leave a fee blank for a manual quote. Enter 0 only for free shipping.'
            : 'Enter the most you can pack together. For example, if one set leaves room for five pairs, enter 5 and 1 on the same row.'}
        </p>
      </div>
      {!prices && (
        <p className="text-sm text-brand-800 bg-brand-50 rounded-xl p-3">
          Use the arrows to order packages from smallest to largest. We’ll choose the first one that fits.
        </p>
      )}
      {rates.map((rate, i) => {
        const title = label(rate);
        const Icon = rate.kind === 'box' ? Box : Package;
        const inUse = Object.values(minimums).includes(title);
        const known = types.filter((t) => rate.fits.some((row) => row[t] !== undefined));
        const columns = types.length <= 4 ? types : Array.from(new Set([...types.slice(0, 2), ...known]));
        const remaining = types.filter((t) => !columns.includes(t));
        return (
          <section key={title} className="border border-gray-200 rounded-xl p-3 sm:p-4 space-y-3">
            <div className="flex gap-2 items-center">
              <Icon size={20} className="text-brand-800 shrink-0" aria-hidden />
              <h3 className="text-charcoal-900 font-bold flex-1 break-words min-w-0">{title}</h3>
              {!prices && (
                <>
                  <button
                    className="p-2 disabled:text-gray-500 disabled:cursor-not-allowed"
                    aria-label={'Move ' + title + ' up'}
                    disabled={!i}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    className="p-2 disabled:text-gray-500 disabled:cursor-not-allowed"
                    aria-label={'Move ' + title + ' down'}
                    disabled={i === rates.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                  <button
                    className="p-2 text-gray-800 disabled:text-gray-500 disabled:cursor-not-allowed"
                    aria-label={'Remove ' + title}
                    disabled={inUse || rates.length === 1}
                    title={inUse ? 'Change the minimum package first' : 'Remove package'}
                    onClick={() => {
                      if (window.confirm('Remove ' + title + ' and its fees?'))
                        update(rates.filter((r) => r !== rate));
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </div>
            {prices ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {regions.map((region, j) => (
                  <label key={region} className="grid min-w-0 text-sm font-medium gap-1">
                    {region} (₱)
                    <input
                      className={inputStyle + ' invalid:border-red-600'}
                      type="number"
                      min="0"
                      max="99999"
                      placeholder="Quote"
                      aria-label={title + ' ' + region}
                      value={rate.fees[j] ?? ''}
                      onChange={(e) =>
                        edit(i, {
                          fees: rate.fees.map((fee, k) =>
                            j === k ? (e.target.value === '' ? null : Number(e.target.value)) : fee,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            ) : (
              <>
                {rate.fits.map((row, j) => (
                  <div key={j}>
                    {j > 0 && <div className="text-xs font-semibold uppercase tracking-widest text-gray-700 mb-2">or</div>}
                    <div className="flex items-end gap-2">
                      <div className="grid grid-cols-2 gap-3 flex-1 min-w-0">
                        {columns.map((t) => (
                          <label key={t} className="text-sm font-medium grid gap-1 break-words min-w-0">
                            {t}
                            <input
                              type="number"
                              min="0"
                              max="99999"
                              inputMode="numeric"
                              placeholder="0"
                              aria-label={title + ' option ' + (j + 1) + ' ' + t}
                              className={inputStyle + ' w-full invalid:border-red-600'}
                              value={row[t] || ''}
                              onChange={(e) =>
                                edit(i, {
                                  fits: rate.fits.map((f, k) =>
                                    j === k ? { ...f, [t]: Number(e.target.value) } : f,
                                  ),
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                      <button
                        className="p-2 mb-1 text-gray-700"
                        aria-label={'Remove ' + title + ' option ' + (j + 1)}
                        onClick={() => edit(i, { fits: rate.fits.filter((_, k) => k !== j) })}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap gap-3 items-center">
                  <button className={link} onClick={() => edit(i, { fits: [...rate.fits, {}] })}>
                    + Add another combination
                  </button>
                  {!!remaining.length && (
                    <select
                      className={inputStyle}
                      value=""
                      aria-label={'Include type in ' + title}
                      onChange={(e) =>
                        edit(i, { fits: [{ ...rate.fits[0], [e.target.value]: 0 }, ...rate.fits.slice(1)] })
                      }
                    >
                      <option value="">Include another type</option>
                      {remaining.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  )}
                </div>
                {!rate.fits.some((row) => Object.values(row).some((n) => n > 0)) && (
                  <p className="text-sm text-amber-800">No capacity yet. This package will be skipped.</p>
                )}
              </>
            )}
          </section>
        );
      })}
      <form
        className="bg-brand-50 rounded-xl p-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const rate: Rate = { kind, name: cleanName(name), fees: regions.map(() => null), fits: [{}] };
          if (!validName(rate.name)) return setError('Enter a size name.');
          if (rates.some((r) => label(r).toLowerCase() === label(rate).toLowerCase()))
            return setError('That package already exists.');
          const next = [...rates, rate];
          update(next);
          setName('');
          setError('');
        }}
      >
        <h3 className="text-charcoal-900 font-bold">Add a pouch or box</h3>
        <div className="flex flex-wrap gap-2">
          <select
            className={inputStyle}
            value={kind}
            aria-label="New package type"
            onChange={(e) => setKind(e.target.value as Parcel)}
          >
            <option value="pouch">Pouch</option>
            <option value="box">Box</option>
          </select>
          <input
            className={inputStyle + ' flex-1'}
            placeholder="Size name"
            aria-label="Size name"
            value={name}
            maxLength={48}
            onChange={(e) => setName(e.target.value)}
          />
          <button className={action}>
            <Plus size={16} /> Add {kind}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p className="text-sm">
          New packages start at the bottom. Set their capacity under What fits and their price under J&amp;T
          rates.
        </p>
      </form>
    </div>
  );
}
