// Inventory editor (Module 13): edit many stock levels inline and save them together in ONE
// all-or-nothing, row-locked transaction. "Set" checks that stock hasn't changed since it was loaded
// (e.g. a customer order was confirmed meanwhile); "Add received" is always safe to apply.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, ImageOff, Save, Search, Undo2 } from 'lucide-react';
import { bulkUpdateStock, errorText, getActorName, serverKeyToSkuKey, setActorName, type BulkConflict } from '../../lib/business/businessApi';
import { buildChangeSet, evaluateDraft, stockStatus, type AdjustMode, type StockDraft } from '../../lib/business/stockEdits';
import type { Sku } from '../../lib/business/salesAnalytics';
import { randomUuid } from '../../lib/uuid';
import { useBusinessData } from './BusinessDataContext';
import { num } from './format';
import { EmptyState, ErrorBanner, Notice, Segmented } from './ui';
import { buttonCls, inputCls } from './styles';

type StockFilter = 'all' | 'low' | 'out';
type Feedback = { tone: 'success' | 'warning'; text: string; details?: string[] } | null;

const STATUS_PILL = {
  out: 'bg-rose-50 text-rose-700 ring-rose-200',
  low: 'bg-amber-50 text-amber-800 ring-amber-200',
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
} as const;
const STATUS_TEXT = { out: 'Out of stock', low: 'Low stock', ok: 'In stock' } as const;

type Props = { onDirtyChange: (dirty: boolean) => void };

function acceptCurrentStock(drafts: Record<string, StockDraft>, conflicts: BulkConflict[]): Record<string, StockDraft> {
  const next = { ...drafts };
  for (const c of conflicts) {
    const key = serverKeyToSkuKey(c.key);
    if (next[key]) next[key] = { ...next[key], baseline: c.current };
  }
  return next;
}

function useEditableSkus(skus: Sku[], query: string, category: string, variant: string, filter: StockFilter, low: number, sortDesc: boolean | null) {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = skus.filter((s) => {
      if (s.archived) return false;
      if (category && s.categoryId !== category) return false;
      if (variant && (s.variationName ?? '').toLowerCase() !== variant) return false;
      if (q && !`${s.productName} ${s.variationName ?? ''}`.toLowerCase().includes(q)) return false;
      const st = stockStatus(s.stock, low);
      return filter === 'all' || (filter === 'out' ? st === 'out' : st === 'low');
    });
    return sortDesc === null ? list : [...list].sort((a, b) => (sortDesc ? b.stock - a.stock : a.stock - b.stock));
  }, [skus, query, category, variant, filter, low, sortDesc]);
}

function StockRow({ sku, draft, mode, low, onChange }: { sku: Sku; draft: StockDraft | undefined; mode: AdjustMode; low: number; onChange: (raw: string) => void }) {
  const result = evaluateDraft(draft, sku.stock);
  const isChanged = result.status === 'valid';
  const isInvalid = result.status === 'invalid';
  const status = stockStatus(isChanged ? result.newStock : sku.stock, low);
  const inputId = `stock-${sku.key}`;
  const hasDrifted = mode === 'set' && draft?.baseline !== undefined && draft.raw.trim() !== '' && draft.baseline !== sku.stock;
  return (
    <li className={`grid grid-cols-[48px_1fr] items-center gap-x-3 gap-y-2 px-3 py-3 sm:grid-cols-[48px_minmax(0,1fr)_90px_120px_170px] ${isChanged ? 'bg-amber-50/70' : ''} ${isInvalid ? 'bg-rose-50/70' : ''}`}>
      <div className="h-12 w-12 overflow-hidden rounded-lg bg-gray-100">
        {sku.imageUrl ? <img src={sku.imageUrl} alt="" width={48} height={48} loading="lazy" className="h-full w-full object-cover" /> : <ImageOff className="m-3.5 h-5 w-5 text-gray-500" aria-hidden />}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-gray-900">{sku.productName}</p>
        <p className="truncate text-xs text-gray-600">{sku.variationName ?? 'Standard'} · {sku.categoryName}</p>
      </div>
      <p className="col-start-2 text-sm text-gray-600 sm:col-start-auto sm:text-right">
        <span className="sm:hidden">Current: </span>
        <span className="font-semibold tabular-nums text-gray-900">{num(sku.stock)}</span>
      </p>
      <span className={`col-start-2 inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset sm:col-start-auto ${STATUS_PILL[status]}`}>
        {STATUS_TEXT[status]}
      </span>
      <div className="col-start-2 sm:col-start-auto">
        <label htmlFor={inputId} className="sr-only">{mode === 'set' ? 'New stock' : 'Quantity received'} for {sku.productName} {sku.variationName ?? ''}</label>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-600">{mode === 'add' ? '+' : '='}</span>
          <input
            id={inputId}
            inputMode="numeric"
            className={`${inputCls} w-24 tabular-nums ${isInvalid ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : isChanged ? 'border-amber-400' : ''}`}
            placeholder={mode === 'set' ? String(sku.stock) : '0'}
            value={draft?.raw ?? ''}
            aria-invalid={isInvalid}
            aria-describedby={isInvalid || isChanged ? `${inputId}-hint` : undefined}
            onChange={(e) => onChange(e.target.value)}
          />
          {isChanged && <span id={`${inputId}-hint`} className="text-xs font-semibold text-amber-700">→ {num(result.newStock)}</span>}
        </div>
        {isInvalid && <p id={`${inputId}-hint`} className="mt-1 text-xs text-rose-700">{result.error}</p>}
        {hasDrifted && <p className="mt-1 text-xs text-amber-800">Stock changed from {num(draft.baseline ?? 0)} while you were editing. Saving will ask you to confirm.</p>}
      </div>
    </li>
  );
}

export function InventoryEditor({ onDirtyChange }: Props) {
  const { skus, catalog, reload, error } = useBusinessData();
  const [mode, setMode] = useState<AdjustMode>('set');
  const [drafts, setDrafts] = useState<Record<string, StockDraft>>({});
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [variant, setVariant] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [low, setLow] = useState(5);
  const [sortDesc, setSortDesc] = useState<boolean | null>(null);
  const [actor, setActor] = useState(getActorName);
  const [isSaving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  // Idempotency key for the current set of edits: kept across retries, reset whenever the edits change.
  const batchRef = useRef<string | null>(null);

  const skusByKey = useMemo(() => new Map(skus.map((s) => [s.key, s])), [skus]);
  const changeSet = useMemo(() => buildChangeSet(drafts, skusByKey), [drafts, skusByKey]);
  const invalidCount = Object.keys(changeSet.errors).length;
  const isDirty = Object.values(drafts).some((d) => d.raw.trim() !== '');
  const visible = useEditableSkus(skus, query, category, variant, filter, low, sortDesc);
  const variants = useMemo(() => [...new Set(skus.map((s) => (s.variationName ?? '').toLowerCase()).filter(Boolean))].sort(), [skus]);

  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);
  useEffect(() => {
    if (!isDirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const handleMode = (next: AdjustMode) => {
    if (next === mode) return;
    if (isDirty && !window.confirm('Switching mode discards your unsaved edits. Continue?')) return;
    batchRef.current = null;
    setDrafts({});
    setMode(next);
  };

  const handleDiscard = () => {
    if (window.confirm('Discard all unsaved stock changes?')) {
      batchRef.current = null;
      setDrafts({});
      setFeedback(null);
    }
  };

  const handleSave = async () => {
    if (!actor.trim()) {
      setFeedback({ tone: 'warning', text: 'Enter your name so the activity log shows who made the change.' });
      return;
    }
    setActorName(actor);
    setSaving(true);
    setFeedback(null);
    try {
      const batchId = batchRef.current ?? randomUuid();
      batchRef.current = batchId;
      const res = await bulkUpdateStock(changeSet.changes, batchId);
      batchRef.current = null;
      if (res.status === 'ok') {
        setDrafts({});
        setFeedback({ tone: 'success', text: `Saved ${res.applied?.length ?? 0} stock change${res.applied?.length === 1 ? '' : 's'}. The storefront now shows the new stock.` });
        await reload();
        return;
      }
      const name = (key: string) => {
        const s = skusByKey.get(serverKeyToSkuKey(key));
        return s ? `${s.productName}${s.variationName ? ` ${s.variationName}` : ''}` : 'An item';
      };
      const details = [
        ...(res.conflicts ?? []).map((c) => `${name(c.key)}: stock changed to ${c.current} since you loaded it (another order or admin).`),
        ...(res.errors ?? []).map((e) => `${name(e.key)}: ${e.error}`),
      ];
      setFeedback({ tone: 'warning', text: 'Nothing was saved. Review the items below; your edits are kept.', details });
      // Accept the server's current stock as the new baseline so a reviewed save can go through.
      setDrafts((d) => acceptCurrentStock(d, res.conflicts ?? []));
      await reload();
    } catch (e) {
      // The save may or may not have reached the server: retrying with the same batch id is safe.
      setFeedback({
        tone: 'warning',
        text: `Could not confirm the save (${errorText(e)}). Press Save again: it will not be applied twice. Edits are kept.`,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {error && <ErrorBanner message={`Could not refresh: ${error}`} onRetry={reload} />}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Edit mode</span>
          <Segmented<AdjustMode> ariaLabel="Edit mode" value={mode} onChange={handleMode} options={[{ value: 'set', label: 'Set new count' }, { value: 'add', label: 'Add received' }]} />
        </div>
        <label className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <span className="sr-only">Search inventory</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-600" aria-hidden />
          <input className={`${inputCls} w-full pl-9`} placeholder="Search product" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Category" className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {catalog.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Variant" className={inputCls} value={variant} onChange={(e) => setVariant(e.target.value)}>
          <option value="">All variants</option>
          {variants.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <Segmented<StockFilter> ariaLabel="Stock filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'low', label: 'Low' }, { value: 'out', label: 'Out' }]} />
        <label className="flex items-center gap-1.5 text-xs text-gray-600">
          Low at ≤
          <input type="number" min={0} className={`${inputCls} w-16`} value={low} onChange={(e) => setLow(Math.max(0, Math.trunc(Number(e.target.value) || 0)))} />
        </label>
        <button type="button" className={buttonCls.secondary} onClick={() => setSortDesc((d) => (d === null ? false : d ? null : true))}>
          <ArrowDownUp className="h-4 w-4" aria-hidden />
          {sortDesc === null ? 'Sort by stock' : sortDesc ? 'Stock: high → low' : 'Stock: low → high'}
        </button>
      </div>

      {feedback && (
        <Notice tone={feedback.tone}>
          <p className="font-semibold">{feedback.text}</p>
          {feedback.details && feedback.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {feedback.details.map((d) => <li key={d}>{d}</li>)}
            </ul>
          )}
        </Notice>
      )}

      {mode === 'add' && <Notice>Enter the quantity you received; it is added to the current stock when you save, even if orders come in meanwhile.</Notice>}

      {visible.length === 0 ? (
        <EmptyState title="No items match these filters" />
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
          {visible.map((s) => (
            <StockRow
              key={s.key}
              sku={s}
              mode={mode}
              low={low}
              draft={drafts[s.key]}
              onChange={(raw) => {
                batchRef.current = null;
                setDrafts((d) => ({ ...d, [s.key]: { mode, raw, baseline: d[s.key]?.baseline ?? s.stock } }));
              }}
            />
          ))}
        </ul>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <p className="mr-auto text-sm text-gray-700" aria-live="polite">
          <strong>{changeSet.changes.length}</strong> unsaved change{changeSet.changes.length === 1 ? '' : 's'}
          {invalidCount > 0 && <span className="ml-2 text-rose-700">· {invalidCount} to fix</span>}
        </p>
        <label className="flex items-center gap-1.5 text-xs text-gray-600">
          Your name
          <input className={`${inputCls} w-36`} value={actor} maxLength={60} placeholder="For the activity log" onChange={(e) => setActor(e.target.value)} />
        </label>
        <button type="button" className={buttonCls.secondary} disabled={!isDirty || isSaving} onClick={handleDiscard}>
          <Undo2 className="h-4 w-4" aria-hidden /> Discard
        </button>
        <button type="button" className={buttonCls.primary} disabled={changeSet.changes.length === 0 || invalidCount > 0 || isSaving} onClick={handleSave}>
          <Save className="h-4 w-4" aria-hidden /> {isSaving ? 'Saving…' : 'Save all changes'}
        </button>
      </div>
    </div>
  );
}

export default InventoryEditor;
