// Grouped, searchable list of every admin tool. Press "/" anywhere on the home page to jump to search.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { ADMIN_TOOL_GROUPS, filterToolGroups, type AdminTarget, type GroupTone } from './adminNav';

const TONE: Record<GroupTone, { dot: string; icon: string; hover: string }> = {
  brand: { dot: 'bg-brand-600', icon: 'bg-brand-50 text-brand-700 group-hover:bg-brand-600 group-hover:text-white', hover: 'hover:border-brand-300' },
  emerald: { dot: 'bg-emerald-600', icon: 'bg-emerald-50 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white', hover: 'hover:border-emerald-300' },
  sky: { dot: 'bg-sky-600', icon: 'bg-sky-50 text-sky-700 group-hover:bg-sky-600 group-hover:text-white', hover: 'hover:border-sky-300' },
  violet: { dot: 'bg-violet-600', icon: 'bg-violet-50 text-violet-700 group-hover:bg-violet-600 group-hover:text-white', hover: 'hover:border-violet-300' },
};

const isTypingTarget = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

function useSlashToFocus(ref: RefObject<HTMLInputElement>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref]);
}

type Props = { onSelect: (target: AdminTarget) => void };

export function AdminNavGroups({ onSelect }: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const groups = useMemo(() => filterToolGroups(ADMIN_TOOL_GROUPS, query), [query]);
  const firstMatch = groups[0]?.tools[0];
  useSlashToFocus(inputRef);

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-heading text-xl font-bold text-gray-900">Manage your store</h2>
          <p className="text-sm text-gray-600">Every tool, grouped by what you are doing.</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-600" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && firstMatch) onSelect(firstMatch.target);
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder="Find a tool…"
            aria-label="Find a tool"
            className="w-full rounded-xl border border-gray-300 bg-white py-2.5 pl-9 pr-12 text-sm text-gray-900 placeholder:text-gray-500 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-gray-300 bg-gray-50 px-1.5 text-[11px] font-semibold text-gray-700 sm:block">/</kbd>
          )}
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-gray-300 bg-white px-4 py-8 text-center text-sm text-gray-700">
          No tool matches “{query}”.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {groups.map((group) => {
            const tone = TONE[group.tone];
            return (
              <div key={group.id} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
                <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
                  <span className={`h-2 w-2 rounded-full ${tone.dot}`} aria-hidden />
                  {group.title}
                </h3>
                <p className="mb-3 pl-4 text-xs text-gray-600">{group.description}</p>
                <ul className="space-y-1">
                  {group.tools.map(({ target, label, hint, Icon }) => (
                    <li key={target}>
                      <button
                        type="button"
                        onClick={() => onSelect(target)}
                        className={`group flex w-full items-center gap-3 rounded-xl border border-transparent px-2 py-2 text-left transition-colors hover:bg-gray-50 ${tone.hover} focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500`}
                      >
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${tone.icon}`}>
                          <Icon className="h-[18px] w-[18px]" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-gray-900">{label}</span>
                          <span className="block truncate text-xs text-gray-600">{hint}</span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-gray-600 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-800" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default AdminNavGroups;
