import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { useAdminEditor } from './useAdminRoute';

it('restores a saved item once when the catalog arrives and preserves edits through refreshes', () => {
  const initAdd = vi.fn();
  const initEdit = vi.fn();
  const { result, rerender } = renderHook(
    (items: { id: string }[]) => useAdminEditor('products', items, !items.length, initAdd, initEdit),
    {
      initialProps: [] as { id: string }[],
      wrapper: ({ children }) => (
        <MemoryRouter initialEntries={['/admin?view=products&action=edit&id=b']}>{children}</MemoryRouter>
      ),
    },
  );
  expect(result.current.currentView).toBe('list');
  rerender([{ id: 'a' }, { id: 'b' }]);
  expect(result.current.currentView).toBe('edit');
  expect(initEdit).toHaveBeenCalledWith({ id: 'b' });
  rerender([{ id: 'b' }]);
  expect(initEdit).toHaveBeenCalledTimes(1);
  expect(initAdd).not.toHaveBeenCalled();
});
