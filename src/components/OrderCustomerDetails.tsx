import { useEffect, useState } from 'react';
import { Check, Copy, Instagram, Mail, MapPin, MessageCircle, Package, Phone, User } from 'lucide-react';

interface Recipient {
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  contact_method: string | null;
  shipping_address: string;
  shipping_barangay: string | null;
  shipping_city: string;
  shipping_state: string;
  shipping_country: string;
  shipping_zip_code: string;
}

export function OrderCustomerDetails({ order }: { order: Recipient }) {
  const [feedback, setFeedback] = useState<{ label: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), feedback.failed ? 5000 : 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ label, failed: false });
    } catch {
      setFeedback({ label, failed: true });
    }
  }

  const method = order.contact_method?.trim();
  const contact = method?.toLowerCase() === 'whatsapp' ? 'WhatsApp'
    : method?.toLowerCase() === 'instagram' ? 'Instagram' : method;
  const ContactIcon = contact === 'Instagram' ? Instagram : contact?.toLowerCase() === 'email' ? Mail
    : contact?.toLowerCase() === 'phone' ? Phone : MessageCircle;
  const addressFields = [
    ['Street address', order.shipping_address],
    ['Barangay', order.shipping_barangay],
    ['City / Municipality', order.shipping_city],
    ['Province', order.shipping_state],
    ['Postal code', order.shipping_zip_code],
    ['Country', order.shipping_country],
  ] as const;
  const address = addressFields.map(([, value]) => value?.trim()).filter(Boolean).join(', ');
  const booking = [order.customer_name?.trim(), order.customer_phone?.trim(), address].join('\n');
  const copied = feedback?.failed ? null : feedback?.label;

  function row(label: string, raw: string | null | undefined, isContact = false) {
    const value = raw?.trim();
    const Icon = copied === label ? Check : Copy;
    return (
      <button key={label} type="button" disabled={!value}
        aria-label={value ? `Copy ${label}: ${value}` : `${label} unavailable`}
        onClick={() => value && copy(label, value)}
        className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left enabled:hover:bg-teal-50 focus-visible:outline-teal-700 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
        <span className="text-xs font-medium text-slate-600 sm:text-sm">{label}</span>
        <span className="flex items-center gap-2 text-sm font-semibold [overflow-wrap:anywhere]">
          {isContact && value && (contact === 'WhatsApp' ? (
            <span className="relative grid place-items-center text-green-700" aria-hidden>
              <MessageCircle size={20} />
              <Phone className="absolute fill-current" size={10} />
            </span>
          ) : <ContactIcon size={18} className="shrink-0 text-teal-700" aria-hidden />)}
          {value || '—'}
        </span>
        <span className="col-start-2 row-span-2 row-start-1 sm:col-start-3 sm:row-span-1">
          {value && <Icon aria-hidden className={`h-8 w-8 rounded-lg p-1.5 ${copied === label ? 'bg-teal-700 text-white' : 'bg-teal-50 text-teal-700'}`} />}
        </span>
      </button>
    );
  }

  return (
    <>
      <section className="rounded-xl border border-slate-200 bg-white text-slate-900">
        <h3 className="flex items-center gap-2 p-4 font-bold text-slate-900">
          <User size={20} className="text-teal-700" aria-hidden /> Customer Information
        </h3>
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {row('Customer name', order.customer_name)}
          {row('Email address', order.customer_email)}
          {row('Phone number', order.customer_phone)}
          {row('Preferred contact', contact, true)}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white text-slate-900">
        <h3 className="flex items-center gap-2 p-4 font-bold text-slate-900">
          <MapPin size={20} className="text-teal-700" aria-hidden /> Shipping Address
        </h3>
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {addressFields.map(([label, value]) => row(label, value))}
        </div>
        <div className="p-4 pt-2">
          <button type="button" disabled={!address} onClick={() => copy('Complete address', address)}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-teal-700 px-2 text-sm font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50">
            {copied === 'Complete address' ? <Check size={18} /> : <Copy size={18} />}
            {copied === 'Complete address' ? 'Copied!' : 'Copy Complete Address'}
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 sm:flex-row sm:items-center">
        <div className="flex flex-1 gap-3">
          <Package className="shrink-0 text-teal-700" size={24} aria-hidden />
          <div>
            <h3 className="font-bold text-teal-950">Copy for Courier Booking</h3>
            <p className="mt-1 text-sm text-teal-900">Name, phone number &amp; complete address in one paste.</p>
          </div>
        </div>
        <button type="button" aria-label="Copy for Courier Booking" onClick={() => copy('Courier details', booking)}
          disabled={!order.customer_name?.trim() || !order.customer_phone?.trim() || !order.shipping_address?.trim()}
          className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
          {copied === 'Courier details' ? <Check size={18} /> : <Copy size={18} />}
          {copied === 'Courier details' ? 'Copied!' : 'Copy'}
        </button>
      </section>
      <div role="status" className={feedback?.failed ? 'fixed inset-x-4 bottom-4 z-50 mx-auto max-w-sm rounded-lg bg-red-800 p-3 text-sm text-white shadow-lg' : 'sr-only'}>
        {feedback && (feedback.failed ? 'Copy failed. Allow clipboard access and try again.' : `${feedback.label} copied!`)}
      </div>
    </>
  );
}
