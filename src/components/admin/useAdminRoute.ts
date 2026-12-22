import { useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ADMIN_TOOL_GROUPS, type AdminView } from './adminNav';

const pages = ADMIN_TOOL_GROUPS.flatMap(group => group.tools.map(tool => tool.target));

export function useAdminRoute() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('view');
  const page = requested === 'business' ? requested :
    pages.find(target => target !== 'add-product' && target === requested) ?? 'dashboard';

  function navigate(view: AdminView, details: Record<string, string> = {}) {
    const next = new URLSearchParams(params);
    for (const key of ['view', 'section', 'tab', 'action', 'id']) next.delete(key);
    if (view !== 'dashboard') next.set('view', view);
    for (const [key, value] of Object.entries(details)) next.set(key, value);
    if (next.toString() !== params.toString()) setParams(next);
  }

  return { page, params, navigate };
}

export function useAdminEditor<T extends { id: string }>(
  view: AdminView, items: T[], loading: boolean, initAdd: () => void, initEdit: (item: T) => void,
) {
  const { page, params, navigate } = useAdminRoute();
  const action = page === view ? params.get('action') : null;
  const editing = action === 'edit' ? items.find(item => item.id === params.get('id')) : undefined;
  const currentView = editing ? 'edit' : action === 'add' ? 'add' : 'list';

  // Initialize once per destination so background data refreshes preserve in-progress changes.
  const initialized = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (currentView === 'list') {
      initialized.current = null;
      return;
    }
    const key = editing ? 'edit:' + editing.id : 'add';
    if (initialized.current === key || (!editing && loading)) return;
    initialized.current = key;
    if (editing) initEdit(editing);
    else initAdd();
  }, [currentView, editing, loading, initAdd, initEdit]);

  return {
    currentView, editing,
    add: () => navigate(view, { action: 'add' }),
    edit: (item: T) => navigate(view, { action: 'edit', id: item.id }),
    close: () => navigate(view),
  } as const;
}

export function useAdminTab<T extends string>(options: readonly T[]) {
  const [params, setParams] = useSearchParams();
  const tab = options.find(value => value === params.get('tab')) ?? options[0];
  function select(next: T) {
    if (next === tab) return;
    const updated = new URLSearchParams(params);
    updated.set('tab', next);
    setParams(updated);
  }
  return [tab, select] as const;
}
