// Synthetic fixtures for Business Suite unit tests (no production data).
import { normalizeOrder, type SalesOrder } from '../../../supabase/functions/_shared/salesCore';
import type { CatalogProduct, Category } from './salesAnalytics';

export function rawOrder(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'o1',
    order_number: 'PA-0001',
    created_at: '2026-12-01T02:00:00Z',
    updated_at: '2026-12-01T02:00:00Z',
    customer_name: 'Juan Dela Cruz',
    customer_email: 'juan@example.com',
    customer_phone: '09171234567',
    shipping_address: '123 Main St',
    shipping_barangay: 'Brgy X',
    shipping_city: 'Pasig',
    shipping_state: 'Metro Manila',
    shipping_zip_code: '1200',
    shipping_country: 'Philippines',
    shipping_location: 'NCR',
    order_items: [
      { product_id: 'p1', product_name: 'Tirzepatide', variation_id: 'v1', variation_name: '10mg', quantity: 2, price: 500, total: 1000 },
    ],
    total_price: 1000,
    discount_applied: 0,
    shipping_fee: 150,
    payment_method_name: 'GCash',
    payment_status: 'pending',
    order_status: 'new',
    promo_code: null,
    seller_id: null,
    ...overrides,
  };
}

export const order = (overrides: Record<string, unknown> = {}): SalesOrder => normalizeOrder(rawOrder(overrides));

export const CATEGORIES: Category[] = [
  { id: 'c1', name: 'Weight Management' },
  { id: 'c2', name: 'Recovery' },
];

export const PRODUCTS: CatalogProduct[] = [
  {
    id: 'p1',
    name: 'Tirzepatide',
    categoryId: 'c1',
    imageUrl: null,
    stock: 0,
    basePrice: 500,
    available: true,
    variations: [
      { id: 'v1', productId: 'p1', name: '10mg', price: 500, stock: 20 },
      { id: 'v2', productId: 'p1', name: '20mg', price: 900, stock: 3 },
    ],
  },
  { id: 'p2', name: 'BPC-157', categoryId: 'c2', imageUrl: null, stock: 8, basePrice: 800, available: true, variations: [] },
];
