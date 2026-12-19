// Google Sheets Integration (Module 12). The Google credentials live only on the server; this page
// manages the spreadsheet link, enable/disable, historical sync, connection test, manual sync and logs.
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, AlertCircle, Copy, ExternalLink, History, PlugZap, RefreshCw } from 'lucide-react';
import {
  errorText,
  sheetsEnqueueAll,
  sheetsLogs,
  sheetsSave,
  sheetsStatus,
  sheetsSyncNow,
  sheetsTest,
  type SheetsFailing,
  type SheetsLog,
  type SheetsStatus,
} from '../../lib/business/businessApi';
import { manilaDateTime, num } from './format';
import { EmptyState, ErrorBanner, LoadingBlock, Notice, Panel } from './ui';
import { buttonCls, inputCls } from './styles';

type Busy = 'save' | 'toggle' | 'test' | 'history' | 'sync' | null;
type Message = { tone: 'success' | 'warning'; text: string } | null;

function StatusSummary({ status }: { status: SheetsStatus }) {
  const healthy = status.enabled && !status.last_error && status.failing === 0;
  const items = [
    { label: 'Status', value: status.enabled ? (healthy ? 'Syncing' : 'Needs attention') : 'Off' },
    { label: 'Last successful sync', value: manilaDateTime(status.last_success_at) },
    { label: 'Waiting to sync', value: num(status.pending) },
    { label: 'Retrying after errors', value: num(status.failing) },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl bg-gray-50 px-3 py-2">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">{i.label}</dt>
          <dd className="mt-0.5 text-sm font-semibold text-gray-900">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Setup({ status }: { status: SheetsStatus }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!status.service_account_email) return;
    await navigator.clipboard.writeText(status.service_account_email);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  if (!status.credentials_configured) {
    return (
      <Notice tone="warning">
        Google credentials are not configured on the server yet. The business owner (or developer) needs to add the
        service-account key as the <code className="rounded bg-white/70 px-1">GOOGLE_SERVICE_ACCOUNT_JSON</code> Supabase
        secret. See docs/business-suite/README.md, “Google Sheets setup”.
      </Notice>
    );
  }
  return (
    <Notice>
      <p>Share your spreadsheet with this address as <strong>Editor</strong> (Google Sheets → Share):</p>
      <p className="mt-1 flex flex-wrap items-center gap-2">
        <code className="break-all rounded bg-white px-2 py-1 text-xs">{status.service_account_email}</code>
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-800 hover:underline" onClick={copy}>
          <Copy className="h-3.5 w-3.5" aria-hidden /> {copied ? 'Copied' : 'Copy'}
        </button>
      </p>
      <p className="mt-1 text-xs">The app can only reach spreadsheets you share with this address. Nothing else in your Google account is accessible.</p>
    </Notice>
  );
}

function LogList({ logs, failing }: { logs: SheetsLog[]; failing: SheetsFailing[] }) {
  return (
    <div className="space-y-3">
      {failing.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="mb-1 font-semibold">Orders waiting to retry (automatic)</p>
          <ul className="space-y-1">
            {failing.map((f) => (
              <li key={f.order_id}>
                <span className="font-mono">{f.order_id.slice(0, 8)}</span> · attempt {f.attempts} · next try {manilaDateTime(f.next_attempt_at)} · {f.last_error}
              </li>
            ))}
          </ul>
        </div>
      )}
      {logs.length === 0 ? (
        <EmptyState title="No sync activity yet" />
      ) : (
        <ul className="divide-y divide-gray-100 text-sm">
          {logs.map((l) => (
            <li key={l.id} className="flex items-start gap-2 py-2">
              {l.level === 'error' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-label="Error" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Success" />}
              <span className="flex-1 text-gray-800">{l.message}</span>
              <span className="whitespace-nowrap text-xs tabular-nums text-gray-600">{manilaDateTime(l.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function GoogleSheetsSettings() {
  const [status, setStatus] = useState<SheetsStatus | null>(null);
  const [logs, setLogs] = useState<{ logs: SheetsLog[]; failing: SheetsFailing[] }>({ logs: [], failing: [] });
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<Message>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([sheetsStatus(), sheetsLogs()]);
      setStatus(s);
      setLogs(l);
      setLink((prev) => prev || s.spreadsheet_url || '');
      setLoadError(null);
    } catch (e) {
      setLoadError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const run = async (kind: Busy, fn: () => Promise<string>) => {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage({ tone: 'success', text: await fn() });
    } catch (e) {
      setMessage({ tone: 'warning', text: errorText(e) });
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    void run('save', async () => {
      await sheetsSave({ spreadsheet: link });
      return link.trim() ? 'Spreadsheet link saved. Use “Test connection” to check access.' : 'Spreadsheet link removed and sync turned off.';
    });
  };

  if (!status) return loadError ? <ErrorBanner message={loadError} onRetry={refresh} /> : <LoadingBlock label="Loading Google Sheets settings…" />;

  return (
    <div className="space-y-4">
      <Panel title="Google Sheets live sync" subtitle="Orders are copied to your spreadsheet in the background a minute or so after they change. Checkout is never slowed down.">
        <div className="space-y-4">
          <StatusSummary status={status} />
          {status.last_error && <ErrorBanner message={`Last error: ${status.last_error}. Failed orders are retried automatically.`} />}
          <Setup status={status} />
          <form onSubmit={handleSave} className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[240px] flex-1 flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Spreadsheet link</span>
              <input className={inputCls} value={link} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => setLink(e.target.value)} />
            </label>
            <button type="submit" className={buttonCls.secondary} disabled={busy !== null}>Save link</button>
            {status.spreadsheet_url && (
              <a href={status.spreadsheet_url} target="_blank" rel="noopener noreferrer" className={buttonCls.secondary}>
                <ExternalLink className="h-4 w-4" aria-hidden /> Open
              </a>
            )}
          </form>
          {message && <Notice tone={message.tone}>{message.text}</Notice>}
          <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-4">
            <button
              type="button"
              className={status.enabled ? buttonCls.danger : buttonCls.primary}
              disabled={busy !== null || !status.spreadsheet_id}
              onClick={() => run('toggle', async () => {
                await sheetsSave({ enabled: !status.enabled });
                return status.enabled ? 'Sync turned off. New changes will not be sent.' : 'Sync turned on. All orders are queued and will appear over the next few minutes; new and changed orders follow automatically.';
              })}
            >
              {status.enabled ? 'Turn sync off' : 'Turn sync on'}
            </button>
            <button type="button" className={buttonCls.secondary} disabled={busy !== null || !status.spreadsheet_id} onClick={() => run('test', async () => {
              const r = await sheetsTest();
              return `Connected to “${r.title}”. Worksheets Orders, Order Items, Daily Sales Summary and Product Sales Summary are ready.`;
            })}>
              <PlugZap className="h-4 w-4" aria-hidden /> {busy === 'test' ? 'Testing…' : 'Test connection'}
            </button>
            <button type="button" className={buttonCls.secondary} disabled={busy !== null || !status.enabled} onClick={() => {
              if (!window.confirm('Queue every existing order for the spreadsheet? Rows already there are updated, never duplicated.')) return;
              void run('history', async () => {
                const r = await sheetsEnqueueAll();
                return `${num(r.queued)} orders queued. They will appear over the next few minutes.`;
              });
            }}>
              <History className="h-4 w-4" aria-hidden /> Sync all past orders
            </button>
            <button type="button" className={buttonCls.secondary} disabled={busy !== null || !status.enabled} onClick={() => run('sync', async () => {
              const r = await sheetsSyncNow();
              return r.status === 'busy' ? (r.message ?? 'A sync is already running.') : `Sync finished: ${r.message ?? 'done'}.`;
            })}>
              <RefreshCw className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} aria-hidden /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
        </div>
      </Panel>
      <Panel title="Sync log" subtitle="Last 50 sync runs (kept for 30 days)">
        <LogList logs={logs.logs} failing={logs.failing} />
      </Panel>
    </div>
  );
}

export default GoogleSheetsSettings;
