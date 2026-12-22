import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OrderCustomerDetails } from './OrderCustomerDetails';

const order = {
  customer_name: 'Mia Santos', customer_phone: '09170000148', customer_email: 'mia@example.com',
  contact_method: 'whatsapp', shipping_address: '24 Sample St.', shipping_barangay: 'Kapitolyo',
  shipping_city: 'Pasig', shipping_state: 'Metro Manila', shipping_country: 'Philippines',
  shipping_zip_code: '1603', shipping_location: null,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('copies each field separately and combines only delivery details for the courier', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(<OrderCustomerDetails order={order} />);
  const address = '24 Sample St., Kapitolyo, Pasig, Metro Manila, 1603, Philippines';
  for (const value of [order.customer_name, order.customer_phone, order.customer_email, 'WhatsApp',
    order.shipping_address, order.shipping_barangay, order.shipping_city, order.shipping_state,
    order.shipping_zip_code, order.shipping_country]) {
    fireEvent.click(screen.getByText(value));
    expect(writeText).toHaveBeenLastCalledWith(value);
    await screen.findByText(/copied!$/);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Copy Complete Address' }));
  expect(writeText).toHaveBeenLastCalledWith(address);
  await screen.findByText('Complete address copied!');
  fireEvent.click(screen.getByRole('button', { name: 'Copy for Courier Booking' }));
  expect(writeText).toHaveBeenLastCalledWith('Mia Santos\n09170000148\n' + address);
  await screen.findByText('Courier details copied!');
});

it('reports clipboard failure without showing success', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } });
  render(<OrderCustomerDetails order={order} />);
  fireEvent.click(screen.getByText(order.customer_phone));
  await screen.findByText(/Copy failed/);
  expect(screen.queryByText('Copied!')).toBeNull();
});

it('skips empty address fields and disables booking without a phone number', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(<OrderCustomerDetails order={{ ...order, customer_phone: ' ', shipping_barangay: null, shipping_zip_code: ' ' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy for Courier Booking' }));
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Copy Complete Address'));
  expect(writeText).toHaveBeenCalledWith('24 Sample St., Pasig, Metro Manila, Philippines');
  await screen.findByText('Complete address copied!');
});
