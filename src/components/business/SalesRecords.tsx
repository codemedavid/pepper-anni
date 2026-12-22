// Sales Records (Module 2 + 10): every order with its line items, filtered and paginated, plus seller
// attribution, atomic confirm/cancel (stock-safe) and refund marking.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, UserCheck } from 'lucide-react';
import { salesStatusLabel, type SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import { assignSeller, cancelOrder, confirmOrder, errorText, setPaymentStatus } from '../../lib/business/businessApi';
import { UNATTRIBUTED_LABEL, scopedRevenue, scopedUnits, type ScopedOrder } from '../../lib/business/salesAnalytics';
import { useBusinessData } from './BusinessDataContext';
import { manilaDateTime, num, peso, skuLabel } from './format';
import { useReportExport } from './useReportExport';
import { EmptyState, ErrorBanner, Notice, Panel, StatusPill } from './ui';
import { buttonCls, inputCls } from './styles';

const PAGE_SIZE = 25;

type Flash = { tone: 'success' | 'warning'; text: string } | null;

function useOrderActions(onDone: () => Promise<void>) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash>(null);

  const act = async (id: string, label: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    setFlash(null);
    try {
      await fn();
      setFlash({ tone: 'success', text: label });
      await onDone();
    } catch (e) {
      setFlash({ tone: 'warning', text: errorText(e) });
    } finally {
      setBusyId(null);
    }
  };
  return { busyId, flash, setFlash, act };
}

function OrderActions({ order, busy, act }: { order: SalesOrder; busy: boolean; act: ReturnType<typeof useOrderActions>['act'] }) {
  const ref = order.orderNumber ?? order.id.slice(0, 8);
  const canConfirm = order.orderStatus === 'new';
  const canCancel = ['new', 'confirmed', 'processing'].includes(order.orderStatus);
  const canRefund = order.paymentStatus === 'paid';
  return (
    <div className="flex flex-wrap gap-2">
      {canConfirm && (
        <button type="button" disabled={busy} className={buttonCls.primary} onClick={() => act(order.id, `Order ${ref} confirmed; stock deducted.`, () => confirmOrder(order.id))}>
          Confirm &amp; deduct stock
        </button>
      )}
      {canCancel && (
        <button
          type="button"
          disabled={busy}
          className={buttonCls.danger}
          onClick={() => {
            if (window.confirm(`Cancel order ${ref}? Stock is returned if it was already deducted.`)) {
              void act(order.id, `Order ${ref} cancelled.`, () => cancelOrder(order.id));
            }
          }}
        >
          Cancel order
        </button>
      )}
      {canRefund && (
        <button
          type="button"
          disabled={busy}
          className={buttonCls.secondary}
          onClick={() => {
            if (window.confirm(`Mark order ${ref} as refunded? It will be excluded from sales totals.`)) {
              void act(order.id, `Order ${ref} marked as refunded.`, () => setPaymentStatus(order.id, 'refunded'));
            }
          }}
        >
          Mark refunded
        </button>
      )}
    </div>
  );
}

function OrderDetail({ s, sellerName, busy, act }: { s: ScopedOrder; sellerName: string; busy: boolean; act: ReturnType<typeof useOrderActions>['act'] }) {
  const o = s.order;
  return (
    <div className="grid gap-4 bg-gray-50/70 p-4 text-sm lg:grid-cols-3">
      <dl className="space-y-1.5">
        <div><dt className="text-xs text-gray-600">Customer</dt><dd className="font-medium text-gray-900">{o.customerName || '—'}</dd></div>
        <div><dt className="text-xs text-gray-600">Contact</dt><dd className="text-gray-800">{o.customerPhone || '—'} · {o.customerEmail || '—'}</dd></div>
        <div><dt className="text-xs text-gray-600">Address</dt><dd className="text-gray-800">{o.address || '—'}</dd></div>
        <div><dt className="text-xs text-gray-600">Seller</dt><dd className="text-gray-800">{sellerName}</dd></div>
        <div><dt className="text-xs text-gray-600">Order ID</dt><dd className="font-mono text-xs text-gray-600">{o.id}</dd></div>
      </dl>
      <div className="lg:col-span-2">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-gray-600">
            <tr><th className="py-1 font-medium">Product</th><th className="py-1 text-right font-medium">Qty</th><th className="py-1 text-right font-medium">Unit price</th><th className="py-1 text-right font-medium">Subtotal</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {o.items.map((it) => (
              <tr key={it.id}>
                <td className="py-1.5 text-gray-800">{skuLabel(it.productName, it.variationName)}</td>
                <td className="py-1.5 text-right tabular-nums">{num(it.quantity)}</td>
                <td className="py-1.5 text-right tabular-nums">{peso(it.unitPrice)}</td>
                <td className="py-1.5 text-right tabular-nums">{peso(it.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="text-xs text-gray-600">
            <tr><td colSpan={3} className="pt-2 text-right">Subtotal</td><td className="pt-2 text-right tabular-nums">{peso(o.subtotal)}</td></tr>
            <tr><td colSpan={3} className="text-right">Discount{o.promoCode ? ` (${o.promoCode})` : ''}</td><td className="text-right tabular-nums">−{peso(o.discount)}</td></tr>
            <tr><td colSpan={3} className="text-right">Shipping</td><td className="text-right tabular-nums">{peso(o.shippingFee)}</td></tr>
            <tr className="text-sm font-bold text-gray-900"><td colSpan={3} className="text-right">Total</td><td className="text-right tabular-nums">{peso(o.total)}</td></tr>
          </tfoot>
        </table>
        <div className="mt-3"><OrderActions order={o} busy={busy} act={act} /></div>
      </div>
    </div>
  );
}

function AssignBar({ selected, onAssigned }: { selected: string[]; onAssigned: (msg: Flash) => Promise<void> }) {
  const { catalog } = useBusinessData();
  const [sellerId, setSellerId] = useState('');
  const [isSaving, setSaving] = useState(false);
  const handleAssign = async () => {
    setSaving(true);
    try {
      const res = await assignSeller(selected, sellerId === 'none' ? null : sellerId);
      await onAssigned({ tone: 'success', text: `Seller updated on ${res.updated} order${res.updated === 1 ? '' : 's'}.` });
    } catch (e) {
      await onAssigned({ tone: 'warning', text: errorText(e) });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">
      <UserCheck className="h-4 w-4" aria-hidden />
      <span className="font-semibold">{selected.length} selected</span>
      <select aria-label="Seller to assign" className={inputCls} value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
        <option value="">Choose seller…</option>
        {catalog.sellers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        <option value="none">Remove seller (unattributed)</option>
      </select>
      <button type="button" className={buttonCls.primary} disabled={!sellerId || isSaving} onClick={handleAssign}>
        {isSaving ? 'Saving…' : 'Assign'}
      </button>
    </div>
  );
}

export function SalesRecords() {
  const { inRange, catalog, reload, error } = useBusinessData();
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { busyId, flash, setFlash, act } = useOrderActions(reload);
  const exporter = useReportExport();

  const rows = useMemo(() => [...inRange].sort((a, b) => b.order.createdAt.localeCompare(a.order.createdAt)), [inRange]);
  // Keep selections across pages, but drop orders removed by a filter or refresh.
  const selectedIds = useMemo(
    () => rows.filter(({ order }) => selected.has(order.id)).map(({ order }) => order.id),
    [rows, selected],
  );
  useEffect(() => {
    if (selectedIds.length !== selected.size) setSelected(new Set(selectedIds));
  }, [selectedIds, selected.size]);
  const sellerNames = useMemo(() => new Map(catalog.sellers.map((s) => [s.id, s.name])), [catalog.sellers]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  const sellerOf = (o: SalesOrder) => (o.sellerId ? (sellerNames.get(o.sellerId) ?? 'Removed seller') : UNATTRIBUTED_LABEL);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allVisibleSelected = visible.length > 0 && visible.every((s) => selected.has(s.order.id));
  const toggleVisible = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      visible.forEach((s) => (allVisibleSelected ? next.delete(s.order.id) : next.add(s.order.id)));
      return next;
    });
  const handleAssigned = async (msg: Flash) => {
    setFlash(msg);
    if (msg?.tone === 'success') setSelected(new Set());
    await reload();
  };

  return (
    <Panel
      title="Sales records"
      subtitle={`${num(rows.length)} order${rows.length === 1 ? '' : 's'} match the current period and filters · newest first`}
      actions={
        <button type="button" className={buttonCls.secondary} disabled={exporter.busy !== null} onClick={() => exporter.run('custom')}>
          <Download className="h-4 w-4" aria-hidden />
          {exporter.busy ? 'Preparing…' : 'Export .xlsx'}
        </button>
      }
    >
      <div className="space-y-3">
        {error && <ErrorBanner message={`Could not refresh: ${error}`} onRetry={reload} />}
        {exporter.error && <ErrorBanner message={exporter.error} />}
        {exporter.lastFile && <Notice tone="success">Downloaded {exporter.lastFile}</Notice>}
        {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}
        {selectedIds.length > 0 && <AssignBar selected={selectedIds} onAssigned={handleAssigned} />}
        {rows.length === 0 ? (
          <EmptyState title="No orders match" message="Change the period or reset the filters to see more orders." />
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-600">
                <tr>
                  <th className="w-8 py-2 pl-4 sm:pl-2"><input type="checkbox" aria-label="Select all orders on this page" checked={allVisibleSelected} onChange={toggleVisible} /></th>
                  <th className="py-2 font-semibold">Order</th>
                  <th className="py-2 font-semibold">Date (Manila)</th>
                  <th className="py-2 font-semibold">Customer</th>
                  <th className="py-2 text-right font-semibold">Qty</th>
                  <th className="py-2 text-right font-semibold">Total</th>
                  <th className="py-2 font-semibold">Payment</th>
                  <th className="py-2 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Seller</th>
                  <th className="w-8 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visible.map((s) => {
                  const o = s.order;
                  const isOpen = expanded === o.id;
                  return (
                    <Fragment key={o.id}>
                      <tr className={`${s.voided ? 'text-gray-600' : 'text-gray-800'} hover:bg-gray-50`}>
                        <td className="py-2.5 pl-4 sm:pl-2"><input type="checkbox" aria-label={`Select order ${o.orderNumber ?? o.id}`} checked={selected.has(o.id)} onChange={() => toggle(o.id)} /></td>
                        <td className="py-2.5 font-semibold">{o.orderNumber ?? o.id.slice(0, 8)}</td>
                        <td className="py-2.5 whitespace-nowrap tabular-nums">{manilaDateTime(o.createdAt)}</td>
                        <td className="max-w-[180px] truncate py-2.5">{o.customerName || '—'}</td>
                        <td className="py-2.5 text-right tabular-nums">{num(scopedUnits(s))}</td>
                        <td className="py-2.5 text-right tabular-nums">
                          {peso(o.total)}
                          {s.scoped && <span className="block text-[11px] text-gray-600">matching: {peso(scopedRevenue(s))}</span>}
                        </td>
                        <td className="py-2.5"><span className="mr-1 text-xs text-gray-600">{o.paymentMethod ?? '—'}</span><StatusPill value={o.paymentStatus} /></td>
                        <td className="py-2.5"><StatusPill value={o.orderStatus} />{s.voided && <span className="ml-1 text-[11px]">({salesStatusLabel(o)})</span>}</td>
                        <td className="max-w-[140px] truncate py-2.5 text-gray-600">{sellerOf(o)}</td>
                        <td className="py-2.5">
                          <button type="button" aria-expanded={isOpen} aria-label={`Details for order ${o.orderNumber ?? o.id}`} className="rounded p-1 text-gray-600 hover:bg-gray-100" onClick={() => setExpanded(isOpen ? null : o.id)}>
                            <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr><td colSpan={10} className="p-0"><OrderDetail s={s} sellerName={sellerOf(o)} busy={busyId === o.id} act={act} /></td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="flex items-center justify-between text-sm text-gray-600" aria-label="Pagination">
            <span>Page {current + 1} of {pages}</span>
            <div className="flex gap-2">
              <button type="button" className={buttonCls.secondary} disabled={current === 0} onClick={() => setPage(current - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" className={buttonCls.secondary} disabled={current >= pages - 1} onClick={() => setPage(current + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </nav>
        )}
      </div>
    </Panel>
  );
}

export default SalesRecords;
