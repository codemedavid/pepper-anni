import { MemoryRouter } from 'react-router-dom';
// Smoke test: every Business Management section renders against realistic (synthetic) data without
// crashing, and the key numbers flow through from orders to the screen.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CATEGORIES, PRODUCTS, order } from '../../lib/business/testFixtures';
import { BusinessDataProvider } from './BusinessDataContext';
import { BusinessSuite } from './BusinessSuite';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const ORDERS = [
  order({ id: 'a1', order_number: 'PA-1001', created_at: hoursAgo(1), updated_at: hoursAgo(1), payment_status: 'paid', order_status: 'confirmed' }),
  order({
    id: 'a2',
    order_number: 'PA-1002',
    created_at: hoursAgo(2),
    updated_at: hoursAgo(2),
    order_items: [
      { product_id: 'p1', product_name: 'Tirzepatide', variation_id: 'v2', variation_name: '20mg', quantity: 1, price: 900, total: 900 },
      { product_id: 'p2', product_name: 'BPC-157', variation_id: null, variation_name: null, quantity: 3, price: 800, total: 2400 },
    ],
    total_price: 3300,
    seller_id: 's1',
  }),
  order({ id: 'a3', order_number: 'PA-1003', created_at: hoursAgo(3), updated_at: hoursAgo(3), order_status: 'cancelled' }),
];

const mockBulkUpdate = vi.fn();

vi.mock('../../lib/business/businessApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/business/businessApi')>();
  return {
    ...actual,
    bulkUpdateStock: (...args: unknown[]) => mockBulkUpdate(...args),
    fetchCatalog: vi.fn(async () => ({
      products: PRODUCTS,
      categories: CATEGORIES,
      sellers: [{ id: 's1', name: 'Ana Reyes', code: 'ANA', active: true }],
    })),
    fetchAllOrders: vi.fn(async () => ORDERS),
    fetchInventoryLog: vi.fn(async () => ({
      entries: [
        { id: 'l1', batch_id: 'b1', product_id: 'p2', variation_id: null, product_name: 'BPC-157', variation_name: null, mode: 'set', previous_quantity: 5, new_quantity: 8, delta: 3, actor: 'Admin: Mia', created_at: hoursAgo(5) },
      ],
      total: 1,
    })),
    sheetsStatus: vi.fn(async () => ({
      enabled: false,
      spreadsheet_id: null,
      spreadsheet_url: null,
      credentials_configured: false,
      service_account_email: null,
      last_success_at: null,
      last_attempt_at: null,
      last_error: null,
      pending: 0,
      failing: 0,
    })),
    sheetsLogs: vi.fn(async () => ({ logs: [], failing: [] })),
  };
});

const renderSuite = () =>
  render(
    <BusinessDataProvider>
      <MemoryRouter><BusinessSuite onBack={vi.fn()} /></MemoryRouter>
    </BusinessDataProvider>,
  );

const openSection = async (name: string) => {
  const nav = screen.getByRole('navigation', { name: 'Business Management sections' });
  await userEvent.click(within(nav).getByRole('button', { name }));
};

describe('Business Management suite (smoke)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    mockBulkUpdate.mockReset();
  });

  it('loads real order data into the overview, excluding cancelled orders', async () => {
    renderSuite();
    expect(await screen.findByRole('heading', { name: 'Sales Overview', level: 1 })).toBeInTheDocument();
    // a1: 1000 + 150 shipping, a2: 3300 + 150 shipping; a3 is cancelled => ₱4,600.00 revenue, 2 orders.
    expect((await screen.findAllByText('₱4,600.00')).length).toBeGreaterThan(0);
  });

  it('renders every section without crashing', async () => {
    renderSuite();
    await screen.findByRole('heading', { name: 'Sales Overview', level: 1 });

    await openSection('Sales Records');
    expect(await screen.findByText('PA-1002')).toBeInTheDocument();

    await openSection('Product Analytics');
    expect(await screen.findByText('Product rankings')).toBeInTheDocument();

    await openSection('Seller Analytics');
    expect(await screen.findByText('Seller performance')).toBeInTheDocument();
    expect(screen.getAllByText('Ana Reyes').length).toBeGreaterThan(0);

    await openSection('Sales Comparison');
    expect(await screen.findByText('Revenue side by side')).toBeInTheDocument();

    await openSection('Inventory Management');
    expect(await screen.findByRole('heading', { name: 'Stock editor' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Planning' }));
    expect(await screen.findByRole('heading', { name: 'Restock planning' })).toBeInTheDocument();
    expect(screen.getAllByText(/estimates/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('radio', { name: 'Activity log' }));
    expect(await screen.findByText('Admin: Mia')).toBeInTheDocument();

    await openSection('Reports & Export');
    expect(await screen.findByText('Complete history')).toBeInTheDocument();

    await openSection('Google Sheets Integration');
    expect(await screen.findByText(/GOOGLE_SERVICE_ACCOUNT_JSON/)).toBeInTheDocument();
  });

  it('counts unsaved stock edits and blocks invalid values', async () => {
    renderSuite();
    await screen.findByRole('heading', { name: 'Sales Overview', level: 1 });
    await openSection('Inventory Management');

    const input = await screen.findByLabelText(/New stock for BPC-157/);
    await userEvent.type(input, '12');
    expect(screen.getByText('unsaved change', { exact: false })).toHaveTextContent('1 unsaved change');
    expect(screen.getByRole('button', { name: /Save all changes/ })).toBeEnabled();

    await userEvent.clear(input);
    await userEvent.type(input, '-4');
    expect(screen.getByRole('button', { name: /Save all changes/ })).toBeDisabled();
  });

  it('retries a save with the same batch id after a lost response, and a new id after edits', async () => {
    renderSuite();
    await screen.findByRole('heading', { name: 'Sales Overview', level: 1 });
    await openSection('Inventory Management');

    await userEvent.type(await screen.findByLabelText(/New stock for BPC-157/), '12');
    await userEvent.type(screen.getByPlaceholderText('For the activity log'), 'Mia');
    const save = screen.getByRole('button', { name: /Save all changes/ });

    mockBulkUpdate.mockRejectedValueOnce(new Error('Network timeout'));
    await userEvent.click(save);
    expect(await screen.findByText(/will not be applied twice/)).toBeInTheDocument();

    mockBulkUpdate.mockRejectedValueOnce(new Error('Network timeout'));
    await userEvent.click(save);
    await vi.waitFor(() => expect(mockBulkUpdate).toHaveBeenCalledTimes(2));
    const [firstChanges, firstBatch] = mockBulkUpdate.mock.calls[0];
    expect(mockBulkUpdate.mock.calls[1][1]).toBe(firstBatch);
    expect(firstChanges).toEqual([expect.objectContaining({ productId: 'p2', mode: 'set', value: 12, expected: 8 })]);

    const input = screen.getByLabelText(/New stock for BPC-157/);
    await userEvent.clear(input);
    await userEvent.type(input, '15');
    mockBulkUpdate.mockResolvedValueOnce({ status: 'ok', applied: [{ key: 'p2:', previous: 8, new: 15 }] });
    await userEvent.click(screen.getByRole('button', { name: /Save all changes/ }));
    await vi.waitFor(() => expect(mockBulkUpdate).toHaveBeenCalledTimes(3));
    expect(mockBulkUpdate.mock.calls[2][1]).not.toBe(firstBatch);
    expect(await screen.findByText(/Saved 1 stock change/)).toBeInTheDocument();
  });
});
