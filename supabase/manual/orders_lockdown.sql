/*
  # Orders lockdown: customers can place orders, nobody can read or change them with the public key

  RUN THIS LAST, BY HAND, only after BOTH are live:
    1. the `business-admin` edge function with the core order actions (orders.page columns=full,
       orders.set_status, orders.save_tracking), and
    2. the website build where Checkout inserts without reading the row back and the Orders,
       Inventory and Sales Analytics screens load orders through `business-admin`.
  Running it earlier breaks checkout on the old website (its insert reads the new row back).

  What it does (no data is changed or deleted):
    - enables Row Level Security on public.orders;
    - allows anon/authenticated to INSERT new, unpaid orders only (status 'new' / payment 'pending');
    - removes SELECT / UPDATE / DELETE for anon/authenticated (the service role, used by edge functions,
      the Telegram bot and SECURITY DEFINER functions such as get_order_details for order tracking,
      is unaffected).

  Check afterwards (as the anon key, e.g. from the browser console on the site):
    supabase.from('orders').select('id').limit(1)   -> returns no rows / permission error
  and place a test order on the storefront.

  Rollback (restores the previous, open behaviour):
    DROP POLICY IF EXISTS orders_public_insert ON public.orders;
    ALTER TABLE public.orders DISABLE ROW LEVEL SECURITY;
    GRANT SELECT, UPDATE, DELETE ON public.orders TO anon, authenticated;
*/

BEGIN;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orders_public_insert ON public.orders;
CREATE POLICY orders_public_insert ON public.orders
  FOR INSERT TO anon, authenticated
  WITH CHECK (order_status = 'new' AND payment_status = 'pending');

REVOKE SELECT, UPDATE, DELETE, TRUNCATE ON public.orders FROM anon, authenticated;
GRANT INSERT ON public.orders TO anon, authenticated;

COMMIT;
