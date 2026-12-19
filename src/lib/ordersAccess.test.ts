// @vitest-environment node
// Guard for the orders lockdown (supabase/manual/orders_lockdown.sql): with RLS on, the public key may only
// INSERT orders, without reading them back. Browser code must therefore never select/update/delete
// `orders` directly; admin screens go through the `business-admin` edge function instead.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const ORDERS_ACCESS = /\.from\(\s*['"]orders['"]\s*\)/g;

describe('browser access to the orders table', () => {
  const hits = sourceFiles(SRC).flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return [...text.matchAll(ORDERS_ACCESS)].map((m) => ({
      file: relative(SRC, file),
      // The query chain that follows `.from('orders')`, up to the end of the statement.
      chain: text.slice(m.index ?? 0, text.indexOf(';', m.index ?? 0)),
    }));
  });

  it('only happens in Checkout', () => {
    expect(hits.map((h) => h.file)).toEqual(['components/Checkout.tsx']);
  });

  it('is an insert that does not read the row back', () => {
    for (const { chain } of hits) {
      expect(chain).toContain('.insert(');
      expect(chain).not.toMatch(/\.(select|update|delete|upsert)\(/);
    }
  });
});
