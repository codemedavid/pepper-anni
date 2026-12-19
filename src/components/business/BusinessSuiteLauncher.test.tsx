import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EdgeError } from '../../lib/edgeApi';
import { BusinessSuiteLauncher } from './BusinessSuiteLauncher';

const mockPing = vi.fn();
vi.mock('../../lib/business/businessApi', () => ({ pingSuite: () => mockPing() }));

describe('BusinessSuiteLauncher', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows every Business Management section when the suite is enabled for this store', async () => {
    mockPing.mockResolvedValueOnce({ enabled: true, sheets_enabled: false });
    const onOpen = vi.fn();
    render(<BusinessSuiteLauncher onOpen={onOpen} />);

    expect(await screen.findByRole('heading', { name: 'Business Management' })).toBeInTheDocument();
    for (const label of ['Sales Overview', 'Sales Records', 'Product Analytics', 'Seller Analytics', 'Sales Comparison', 'Inventory Management', 'Reports & Export', 'Google Sheets']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    await userEvent.click(screen.getByText('Inventory Management'));
    expect(onOpen).toHaveBeenCalledWith('inventory');
  });

  it('renders nothing when the suite is disabled (other stores are unaffected)', async () => {
    mockPing.mockResolvedValueOnce({ enabled: false, sheets_enabled: false });
    const { container } = render(<BusinessSuiteLauncher onOpen={vi.fn()} />);
    await vi.waitFor(() => expect(mockPing).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the backend is not deployed', async () => {
    mockPing.mockRejectedValueOnce(new EdgeError('Not found', 404));
    const { container } = render(<BusinessSuiteLauncher onOpen={vi.fn()} />);
    await vi.waitFor(() => expect(mockPing).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('asks for a password change before exposing customer data', async () => {
    mockPing.mockRejectedValueOnce(new EdgeError('Change the admin password first', 403));
    render(<BusinessSuiteLauncher onOpen={vi.fn()} />);
    expect(await screen.findByText(/Change the admin password/)).toBeInTheDocument();
    expect(screen.queryByText('Sales Records')).not.toBeInTheDocument();
  });
});
