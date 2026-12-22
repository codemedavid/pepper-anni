import { useAdminTab } from './admin/useAdminRoute';
import { useState } from 'react';
import { Truck, X } from 'lucide-react';
import type { Product } from '../types';
import {
  pair,
  complete,
  quote,
  readSettings,
  saveSettings,
  validSettings,
  regions,
  suggestedType,
  type Settings,
  type Parcel,
} from '../lib/packaging';
import { action, inputStyle, link, Minimum, PackingField } from './PackingField';
import ParcelRates from './ParcelRates';
import PackingPresets from './PackingPresets';

type Item = Pick<Product, 'id' | 'name'> & {
  variations?: Pick<NonNullable<Product['variations']>[number], 'id' | 'name'>[];
};
type Props = { products: Item[]; onBack?: () => void; loading?: boolean; error?: string | null };
type Choice = { id: string; name: string; parent?: string; suggestion?: string };

const tabIds = ['fits', 'products', 'types', 'rates'] as const;
const tabs = ['What fits', 'Products', 'Packing types', 'J&T rates'];
const panel = 'rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 shadow-sm min-w-0';

function choices(products: Item[]): Choice[] {
  return products.flatMap((p) => [
    { id: p.id, name: p.name },
    ...(p.variations || []).map((v) => ({
      id: p.id + ':' + v.id,
      parent: p.id,
      name: p.name + ' · ' + v.name,
      suggestion: suggestedType(v.name),
    })),
  ]);
}

function resolve(s: Settings, p: Choice) {
  const type = s.assignments[p.id] || (p.parent && s.assignments[p.parent]) || '';
  const minimum = s.minimums['sku:' + p.id] || (p.parent && s.minimums['sku:' + p.parent]);
  return { type, minimum };
}

export default function PackagingManager({ products, onBack, loading, error }: Props) {
  const [saved, setSaved] = useState(() => {
    try {
      return readSettings();
    } catch {
      return null;
    }
  });
  const [draft, setDraft] = useState(saved);
  const [tabId, setTab] = useAdminTab(tabIds);
  const tab = tabIds.indexOf(tabId);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [missing, setMissing] = useState(false);
  const [selected, select] = useState<string[]>([]);
  const [bulk, setBulk] = useState('');
  const [region, setRegion] = useState(0);
  const [kind, setKind] = useState<Parcel | 'auto'>('auto');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const back = onBack && (
    <button
      className={link}
      onClick={() => {
        if (!dirty || window.confirm('Discard unsaved changes?')) onBack();
      }}
    >
      ← Dashboard
    </button>
  );
  if (!draft)
    return (
      <div className={panel}>
        {back}
        <p role="alert">Could not read saved packaging. Check your browser storage and reload.</p>
      </div>
    );
  const { rates, assignments, types, minimums } = draft;
  const valid = validSettings(draft);
  function change(next: Settings) {
    setDraft(next);
    setMessage('');
  }
  function save() {
    if (!draft || !valid) return;
    try {
      if (JSON.stringify(readSettings()) !== JSON.stringify(saved)) {
        setMessage('Settings changed in another tab. Reload before editing.');
        return;
      }
      saveSettings(draft);
      setSaved(draft);
      setMessage('Saved in this browser.');
    } catch {
      setMessage('Save failed. Check browser storage and try again.');
    }
  }
  const options = choices(products);
  const visible = options.filter(
    (p) =>
      (!missing || !resolve(draft, p).type) && p.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const checked = visible.filter((p) => selected.includes(p.id));
  const suggestions = options.filter(
    (p) => p.suggestion && types.includes(p.suggestion) && !resolve(draft, p).type,
  );
  const testTypes = [...new Set([pair, complete, ...types].filter((t) => types.includes(t)))];
  const testItems = [
    ...testTypes.map((type) => ({ id: 'type:' + type, name: type, type, minimum: undefined })),
    ...options.map((p) => ({ ...p, ...resolve(draft, p) })),
  ];
  const lines = testItems.filter((p) => counts[p.id] > 0);
  const result = valid
    ? quote(
        draft,
        lines.map((p) => ({ ...p, quantity: counts[p.id] })),
        region,
        kind,
      )
    : { reason: 'Check the highlighted values.' };
  function quantity(id: string, n: number) {
    setCounts((old) => ({ ...old, [id]: n }));
  }
  function test(id: string) {
    quantity(id, (counts[id] || 0) + 1);
    if (window.innerWidth < 1024) document.getElementById('shipment')?.scrollIntoView();
  }
  const side = (
    <aside
      id="shipment"
      className={
        panel + ' space-y-4 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-4 lg:max-h-[93vh] lg:overflow-auto'
      }
    >
      <h2 className="text-charcoal-900 font-bold text-lg flex gap-2 items-center">
        <Truck size={20} />
        Test shipment
      </h2>
      <p className="text-sm text-gray-800">
        Try an example or enter quantities. One pair means one vial with its BAC water.
      </p>
      <label className="block text-sm font-semibold">
        Destination
        <select
          className={inputStyle + ' w-full mt-1'}
          value={region}
          onChange={(e) => setRegion(+e.target.value)}
        >
          {regions.map((r, i) => (
            <option value={i} key={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <div className="space-y-3">
        {testItems
          .filter((p, i) => i < 2 || counts[p.id] !== undefined)
          .map((p, i) => (
            <div key={p.id} className="flex items-center gap-1 text-sm">
              <span className="flex-1 min-w-0 break-words font-medium">{p.name}</span>
              <div className="flex rounded-lg border border-gray-300 items-center">
                <button
                  className="w-9 h-11 text-xl disabled:text-gray-600 disabled:cursor-not-allowed"
                  aria-label={'Remove one ' + p.name}
                  disabled={!counts[p.id]}
                  onClick={() => quantity(p.id, counts[p.id] - 1)}
                >
                  −
                </button>
                <input
                  className="w-12 text-center font-semibold text-gray-900 placeholder:text-gray-700 placeholder:opacity-100 bg-white"
                  inputMode="numeric"
                  aria-label={p.name + ' quantity'}
                  value={counts[p.id] || ''}
                  placeholder="0"
                  onChange={(e) => {
                    if (/^\d{0,5}$/.test(e.target.value)) quantity(p.id, +e.target.value);
                  }}
                />
                <button
                  className="w-9 h-11 text-xl"
                  aria-label={'Add one ' + p.name}
                  disabled={counts[p.id] === 99999}
                  onClick={() => quantity(p.id, (counts[p.id] || 0) + 1)}
                >
                  +
                </button>
              </div>
              {i >= 2 && (
                <button
                  aria-label={'Remove ' + p.name}
                  onClick={() =>
                    setCounts((old) => {
                      const next = { ...old };
                      delete next[p.id];
                      return next;
                    })
                  }
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
      </div>
      {testTypes.length > 2 && (
        <select
          aria-label="Add packing type"
          className={inputStyle + ' w-full'}
          value=""
          onChange={(e) => test('type:' + e.target.value)}
        >
          <option value="" disabled>
            Add another type
          </option>
          {testTypes.slice(2).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      )}
      {testTypes.includes(pair) && testTypes.includes(complete) && (
        <div className="flex flex-wrap gap-2">
          {[
            [5, 0, '5 pairs'],
            [5, 1, '1 set + 5 pairs'],
            [0, 10, '10 sets'],
          ].map(([pairs, sets, title]) => (
            <button
              className="text-sm font-semibold px-2 py-2 rounded-lg bg-brand-50 text-brand-800"
              key={title}
              onClick={() => {
                setCounts({ ['type:' + pair]: +pairs, ['type:' + complete]: +sets });
                setKind('auto');
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite" className="bg-brand-50 p-4 text-brand-800 rounded-xl">
        {result.reason ? (
          <p className="text-sm font-medium">{result.reason}</p>
        ) : (
          <>
            <p className="font-bold">{result.name}</p>
            <strong className="text-3xl">₱{result.fee?.toLocaleString('en-PH')}</strong>
            <p className="text-xs">Estimated J&amp;T fee · {regions[region]}</p>
          </>
        )}
      </div>
      <div className="flex justify-between gap-2">
        <select
          className={inputStyle}
          value={kind}
          aria-label="Package type"
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="auto">Automatic</option>
          <option value="pouch">Pouch only</option>
          <option value="box">Box only</option>
        </select>
        <button
          className={link}
          onClick={() => {
            setCounts({});
            setKind('auto');
          }}
        >
          Clear
        </button>
      </div>
    </aside>
  );
  return (
    <main className="min-h-screen bg-theme-bg text-gray-900">
      <div className="max-w-6xl mx-auto p-3 sm:p-6 space-y-4">
        {back}
        <div className="flex items-center flex-wrap justify-between gap-2">
          <div>
            <h1 className="text-charcoal-900 font-bold text-2xl sm:text-3xl">Product packaging</h1>
            <p className="text-sm text-gray-800">
              Local test only. Sample capacities and fees do not change customer checkout.
            </p>
          </div>
          <div className="flex gap-3">
            {dirty && (
              <button
                className={link}
                onClick={() => {
                  if (window.confirm('Discard all changes?')) {
                    setDraft(saved);
                    setMessage('');
                    select([]);
                    setBulk('');
                    setCounts({});
                  }
                }}
              >
                Discard
              </button>
            )}
            <button className={action} disabled={!valid || !dirty} onClick={save}>
              Save all changes
            </button>
          </div>
        </div>
        <p role="status" className="text-sm text-brand-800">
          {message || (!valid ? 'Use whole values from 0 to 99,999.' : dirty ? 'Unsaved changes' : '')}
        </p>
        {draft.converted && (
          <div className="bg-amber-50 p-3 text-sm rounded-xl">
            Your old prices and assignments were carried over. Check the suggested capacities and add mixed
            orders before relying on estimates.
            <button className={link + ' ml-2'} onClick={() => change({ ...draft, converted: false })}>
              Reviewed
            </button>
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
          {side}
          <div className="lg:col-start-1 lg:row-start-1 min-w-0">
            <section className={panel}>
              <div className="grid grid-cols-2 sm:flex gap-1 mb-5 border-b pb-3">
                {tabs.map((t, i) => (
                  <button
                    key={t}
                    aria-pressed={tab === i}
                    onClick={() => setTab(tabIds[i])}
                    className={tab === i ? action : link + ' px-3'}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {tab === 0 || tab === 3 ? (
                <ParcelRates
                  key={tab}
                  settings={draft}
                  prices={tab === 3}
                  update={(next) => change({ ...draft, rates: next })}
                />
              ) : tab === 2 ? (
                <PackingPresets
                  settings={draft}
                  update={(next) => {
                    if (!next.types.includes(bulk)) setBulk('');
                    change(next);
                  }}
                />
              ) : (
                <div className="space-y-4">
                  <p className="text-sm">
                    Choose how each product is packed. Options use the product’s type unless you give them a
                    different one.
                  </p>
                  {!!suggestions.length && (
                    <div className="rounded-xl bg-brand-50 p-3 text-sm">
                      <p>
                        We can group {suggestions.length} options by name. Complete Set and Vial with BAC
                        Water will each get their own packing type. Review before saving.
                      </p>
                      <button
                        className={link}
                        onClick={() => {
                          const next = { ...assignments };
                          suggestions.forEach((p) => {
                            next[p.id] = p.suggestion!;
                          });
                          change({ ...draft, assignments: next });
                          setMissing(false);
                          setSearch('');
                          select([]);
                        }}
                      >
                        Assign matching options
                      </button>
                    </div>
                  )}
                  <div className="flex gap-3 items-center flex-wrap text-sm">
                    <input
                      type="search"
                      aria-label="Find products"
                      placeholder="Find products or options"
                      className={inputStyle + ' flex-1'}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        select([]);
                      }}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={missing}
                        onChange={(e) => {
                          setMissing(e.target.checked);
                          select([]);
                        }}
                      />{' '}
                      Unassigned only
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 bg-brand-50 p-3 rounded-xl text-sm">
                    <label>
                      <input
                        type="checkbox"
                        disabled={!visible.length}
                        checked={!!visible.length && checked.length === visible.length}
                        onChange={(e) => select(e.target.checked ? visible.map((p) => p.id) : [])}
                      />{' '}
                      Select all {visible.length}
                    </label>
                    {!!checked.length && (
                      <>
                        <PackingField name="Bulk" types={types} value={bulk} onChange={setBulk} />
                        <button
                          className={action}
                          disabled={!bulk}
                          onClick={() => {
                            const next = { ...assignments };
                            checked.forEach((p) => {
                              next[p.id] = bulk;
                            });
                            change({ ...draft, assignments: next });
                            select([]);
                          }}
                        >
                          Apply to {checked.length}
                        </button>
                      </>
                    )}
                  </div>
                  {loading ? (
                    <p>Loading products…</p>
                  ) : error ? (
                    <p role="alert">{error}</p>
                  ) : (
                    !visible.length && <p>No matching products.</p>
                  )}
                  <div className="divide-y max-h-[60vh] overflow-auto">
                    {visible.map((p) => {
                      const { type } = resolve(draft, p);
                      const id = 'sku:' + p.id;
                      return (
                        <div className="py-3 text-sm" key={p.id}>
                          <div className="flex items-center gap-2 flex-wrap">
                            <label className="flex items-center gap-2 flex-1 min-w-[145px] font-medium">
                              <input
                                type="checkbox"
                                checked={selected.includes(p.id)}
                                onChange={(e) =>
                                  select(
                                    e.target.checked
                                      ? [...selected, p.id]
                                      : selected.filter((v) => v !== p.id),
                                  )
                                }
                              />
                              {p.name}
                            </label>
                            <PackingField
                              name={p.name}
                              types={types}
                              value={assignments[p.id] || ''}
                              empty={p.parent ? 'Use product type' : 'Choose type'}
                              onChange={(v) =>
                                change({ ...draft, assignments: { ...assignments, [p.id]: v } })
                              }
                            />
                            <button
                              className={link}
                              disabled={!type}
                              aria-label={'Test ' + p.name}
                              onClick={() => test(p.id)}
                            >
                              + Test
                            </button>
                          </div>
                          <details className="ml-5 text-gray-800">
                            <summary className="cursor-pointer py-1">
                              Minimum package ·{' '}
                              {minimums[id] ||
                                (p.parent && minimums['sku:' + p.parent]) ||
                                minimums[type] ||
                                'Automatic'}
                            </summary>
                            <p>
                              The larger minimum applies. Product options inherit the product minimum unless
                              you choose another.
                            </p>
                            <Minimum
                              name={p.name}
                              value={minimums[id]}
                              rates={rates}
                              onChange={(v) => change({ ...draft, minimums: { ...minimums, [id]: v } })}
                            />
                          </details>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
