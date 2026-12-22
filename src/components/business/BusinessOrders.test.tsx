import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { canChangeOrderStatus } from '../../../supabase/functions/_shared/salesCore';
import { callEdge } from '../../lib/edgeApi';
import { clearBusinessCache, readBusinessCache } from '../../lib/business/dataCache';
import { rawOrder } from '../../lib/business/testFixtures';
import { BusinessDataProvider, useBusinessData } from './BusinessDataContext';
import { SalesRecords } from './SalesRecords';

vi.mock('../../lib/edgeApi', () => ({ callEdge: vi.fn() }));

afterEach(() => {
  vi.resetAllMocks();
  clearBusinessCache();
  sessionStorage.clear();
});

it('prevents skipping or repeating stock deductions and cancelling after shipment', () => {
  for (const next of ['processing', 'shipped', 'delivered']) {
    expect(canChangeOrderStatus('new', next)).toBe(false);
  }
  for (const from of ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled']) {
    expect(canChangeOrderStatus(from, 'new')).toBe(false);
  }
  expect(canChangeOrderStatus('shipped', 'cancelled')).toBe(false);
  expect(canChangeOrderStatus('cancelled', 'confirmed')).toBe(false);
  expect(canChangeOrderStatus('new', 'confirmed')).toBe(true);
  expect(canChangeOrderStatus('processing', 'cancelled')).toBe(true);
  expect(canChangeOrderStatus('confirmed', 'shipped')).toBe(true);
  expect(canChangeOrderStatus('shipped', 'delivered')).toBe(true);
});

it('does not restore customer data after leaving the dashboard during a load', async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  vi.mocked(callEdge).mockResolvedValueOnce({}).mockReturnValueOnce(
    pending.then(() => ({ orders: [rawOrder()], next_offset: null })),
  );
  const view = render(<BusinessDataProvider><div /></BusinessDataProvider>);
  view.unmount();
  clearBusinessCache();
  await act(async () => finish());
  expect(readBusinessCache()).toBeNull();
});

function Records() {
  const { filters, setFilters } = useBusinessData();
  return <>
    <button onClick={() => setFilters({ ...filters, orderQuery: '0002' })}>Filter</button>
    <SalesRecords />
  </>;
}

it('assigns only the selected orders still matching the filter', async () => {
  const created_at = new Date().toISOString();
  vi.mocked(callEdge).mockResolvedValueOnce({}).mockResolvedValueOnce({
    orders: [rawOrder({ created_at }), rawOrder({ created_at, id: 'o2', order_number: 'PA-0002' })],
    next_offset: null,
  }).mockResolvedValueOnce({ updated: 1 }).mockResolvedValueOnce({}).mockResolvedValueOnce({ orders: [], next_offset: null });
  render(<BusinessDataProvider><Records /></BusinessDataProvider>);
  fireEvent.click(await screen.findByLabelText('Select all orders on this page'));
  fireEvent.click(screen.getByText('Filter'));
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Seller to assign'), { target: { value: 'none' } });
  await act(async () => { fireEvent.click(screen.getByText('Assign')); });
  expect(callEdge).toHaveBeenCalledWith('business-admin', expect.objectContaining({
    action: 'orders.assign_seller', order_ids: ['o2'],
  }), expect.anything());
});
