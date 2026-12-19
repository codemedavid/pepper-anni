// Google Sheets API client for Deno edge functions (no third-party deps).
//
// Auth: a Google Cloud SERVICE ACCOUNT. Its JSON key lives ONLY in the edge-function secret
// GOOGLE_SERVICE_ACCOUNT_JSON (encrypted at rest by Supabase, never sent to browsers). The spreadsheet is
// shared with the service account's e-mail (Editor) — nothing else in the owner's Google account is reachable.
//
// Writes use valueInputOption=RAW, so Google never evaluates cell text as a formula.
import { groupRowsForDeletion } from './sheetsPlan.ts';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri: string;
}

export class GoogleApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Parses the service-account secret. Returns null when missing or malformed (never throws, never logs it). */
export function loadServiceAccount(): ServiceAccount | null {
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const email = parsed.client_email;
    const key = parsed.private_key;
    if (typeof email !== 'string' || !email.includes('@') || typeof key !== 'string' || !key.includes('PRIVATE KEY')) {
      return null;
    }
    const tokenUri =
      typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://') ? parsed.token_uri : DEFAULT_TOKEN_URI;
    return { client_email: email, private_key: key, token_uri: tokenUri };
  } catch {
    return null;
  }
}

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '');
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

let cachedToken: { email: string; token: string; exp: number } | null = null;

export async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.email === sa.client_email && cachedToken.exp - 60 > now) return cachedToken.token;

  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = b64url(
    enc.encode(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: sa.token_uri, iat: now, exp: now + 3600 })),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claims}`)));
  const assertion = `${header}.${claims}.${b64url(sig)}`;

  const res = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw new GoogleApiError(`Google sign-in failed: ${data.error_description ?? res.status}`, res.status);
  }
  cachedToken = { email: sa.client_email, token: data.access_token, exp: now + (data.expires_in ?? 3600) };
  return data.access_token;
}

export interface SheetMeta {
  sheetId: number;
  title: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SheetsClient {
  constructor(
    private readonly spreadsheetId: string,
    private readonly token: string,
  ) {}

  /**
   * 429 is always retried (Google rejected the request without applying it). 5xx is retried only for
   * idempotent requests: a non-idempotent one (append, row delete, add sheet) may already have been
   * applied, and repeating it could duplicate or delete the wrong rows. The outbox queue retries those
   * orders instead, and the upsert is idempotent.
   */
  private async call<T>(path: string, init: RequestInit = {}, idempotent = true, attempt = 0): Promise<T> {
    const res = await fetch(`${API}/${encodeURIComponent(this.spreadsheetId)}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    });
    const isRetryable = res.status === 429 || (idempotent && res.status >= 500);
    if (isRetryable && attempt < 3) {
      await sleep(1000 * 2 ** attempt + Math.floor(Math.random() * 400));
      return this.call<T>(path, init, idempotent, attempt + 1);
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok) {
      const hint =
        res.status === 403
          ? ' (share the spreadsheet with the service-account e-mail as Editor)'
          : res.status === 404
            ? ' (spreadsheet not found: check the URL)'
            : '';
      throw new GoogleApiError(`Google Sheets error ${res.status}: ${data.error?.message ?? 'request failed'}${hint}`, res.status);
    }
    return data as T;
  }

  async getMeta(): Promise<{ title: string; sheets: SheetMeta[] }> {
    const data = await this.call<{ properties?: { title?: string }; sheets?: { properties: SheetMeta }[] }>(
      '?fields=properties.title,sheets.properties(sheetId,title)',
    );
    return {
      title: data.properties?.title ?? '',
      sheets: (data.sheets ?? []).map((s) => ({ sheetId: s.properties.sheetId, title: s.properties.title })),
    };
  }

  async addSheets(titles: string[]): Promise<void> {
    if (titles.length === 0) return;
    await this.call(':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: titles.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })),
      }),
    }, false);
  }

  async getValues(range: string): Promise<string[][]> {
    const data = await this.call<{ values?: unknown[][] }>(
      `/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS`,
    );
    return (data.values ?? []).map((row) => row.map((v) => (v === null || v === undefined ? '' : String(v))));
  }

  async batchUpdateValues(data: { range: string; values: (string | number)[][] }[]): Promise<void> {
    if (data.length === 0) return;
    await this.call('/values:batchUpdate', {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    });
  }

  async append(range: string, values: (string | number)[][]): Promise<void> {
    if (values.length === 0) return;
    await this.call(`/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values }),
    }, false);
  }

  async clear(range: string): Promise<void> {
    await this.call(`/values/${encodeURIComponent(range)}:clear`, { method: 'POST', body: '{}' });
  }

  /** Deletes 1-based sheet rows in one request (runs are deleted bottom-up so indexes stay valid). */
  async deleteRows(sheetId: number, rows: number[]): Promise<void> {
    const runs = groupRowsForDeletion(rows);
    if (runs.length === 0) return;
    await this.call(':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: runs.map((r) => ({
          deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: r.start - 1, endIndex: r.end } },
        })),
      }),
    }, false);
  }
}
