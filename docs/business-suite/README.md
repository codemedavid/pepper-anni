# Business Management Suite: Setup & Deploy Guide

Adds the **Business Management** area to the Pepper Ani admin dashboard: Sales Overview, Sales Records,
Product Analytics, Seller Analytics, Sales Comparison, Inventory Management, Reports & Export (Excel) and
Google Sheets live sync.

Project ref: `fjtzqgnhfgrbwylgamcz` (from `supabase/config.toml`).

Do the steps **in order**. Deploy the website **after** steps 1–2. Until the `business-admin` function
exists, the dashboard simply doesn't show the Business Management group.

---

## 1. Apply the migration

```bash
supabase link --project-ref fjtzqgnhfgrbwylgamcz
supabase db push
```

Or paste `supabase/migrations/20261217000000_business_suite.sql` into the SQL editor.

The migration is **additive only**:
- New tables: `bsuite_config`, `sellers`, `inventory_adjustments`, `bsuite_sheets_queue`, `bsuite_sheets_log`.
- One new nullable column, `orders.seller_id`. Existing orders stay *unattributed*; nothing is auto-assigned.
- Two new indexes on `orders`, a few new functions, and one exception-safe trigger on `orders` that only
  queues the order id for Google Sheets.

No existing row, column, policy or function is changed or dropped, and re-running the migration is safe.

It also does the following automatically:
- Creates the Vault secret `bsuite_dispatch_secret`. This shared secret lets the database's background job
  call the sync worker.
- Copies the edge-function URL from `protocol_config`.
- Schedules the cron job `bsuite-sheets-sync`, which runs every minute and does nothing unless Sheets sync
  is turned on and there is work queued.

Check it:
```sql
select enabled, function_base_url, sheets_enabled from bsuite_config;
select name from vault.secrets where name = 'bsuite_dispatch_secret';
select jobname, schedule from cron.job where jobname = 'bsuite-sheets-sync';
```

- If `function_base_url` is empty, set it:
  `update bsuite_config set function_base_url = 'https://fjtzqgnhfgrbwylgamcz.supabase.co/functions/v1';`.
  Saving the Google Sheets settings also fills it in.
- If the secret is missing (the migration prints a warning when Vault isn't writable), create it:
  `select vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'bsuite_dispatch_secret');`

## 2. Deploy the edge function

```bash
supabase functions deploy business-admin
```

`supabase/config.toml` already sets `verify_jwt = false`, because the function does its own auth:
- **Admin actions** need a valid admin session token (the same login as the dashboard), and the shared
  admin password must already have been changed (`admin_credentials.must_rotate = false`).
- **The background worker** needs the Vault dispatch secret.

## 3. Deploy the website

Merge the branch and let Vercel build it. **No new frontend environment variables are needed**, and no
credential is ever sent to the browser.

## 4. Smoke test (2 minutes)

1. Log in at `/admin`. The **Business Management** group appears under the stats.
2. Open **Sales Overview** and check that the numbers match a few known orders.
3. Open **Inventory Management** and enter your name. Change one stock value, **Save all changes**, and
   check that the storefront shows the new stock and the **Activity log** shows the change.
4. Open **Reports & Export** and download "Complete transaction history".
5. In the existing **Orders** screen, confirm a test order (stock goes down) and cancel it (stock comes back).
6. Place a test order on the storefront.

## 5. Lock the orders table (last step, by hand)

Only after steps 2 **and** 3 are live and the smoke test passed, run
`supabase/manual/orders_lockdown.sql` in the SQL editor. After that, the public key can only *place* new,
unpaid orders. Reading, changing or deleting orders is only possible through the admin-only edge function.

**Do not run it earlier.** The old website's checkout reads the new order back, which the lockdown refuses,
so checkout would fail until the new website is live. The file contains a check you can run afterwards and a
one-step rollback.

---

## Google Sheets setup (business owner, one time)

This needs someone with access to a Google account. It takes about 10 minutes.

### A. Create a service account (Google Cloud)
1. Go to <https://console.cloud.google.com/>, then **Select project** > **New project** (e.g. "Pepper Ani Sync").
2. Go to **APIs & Services** > **Library**, search "Google Sheets API" and click **Enable**.
3. Go to **APIs & Services** > **Credentials** > **Create credentials** > **Service account**.
   Name it e.g. `pepper-ani-sheets` and skip the optional role steps.
4. Open the service account and go to **Keys** > **Add key** > **Create new key** > **JSON**. A `.json` file downloads.
   **Treat this file like a password.** Don't email it, commit it, or paste it anywhere except the next step.

### B. Store the key on the server (Supabase)
Either use the dashboard: **Project Settings** > **Edge Functions** > **Secrets** > add `GOOGLE_SERVICE_ACCOUNT_JSON`
with the **entire contents** of the JSON file. Or use the CLI:
```bash
supabase secrets set GOOGLE_SERVICE_ACCOUNT_JSON="$(cat ~/Downloads/pepper-ani-sync-xxxx.json)"
```
Supabase stores secrets encrypted, and they are only readable by edge functions. Delete the downloaded file afterwards.

### C. Connect the spreadsheet (admin dashboard)
1. Create a Google Sheet (or use an existing one).
2. In the admin, open **Business Management** > **Google Sheets Integration**. The page shows the service-account
   email (`…@….iam.gserviceaccount.com`). In Google Sheets, click **Share** and add that email as an **Editor**.
3. Paste the spreadsheet link and click **Save link**, then **Test connection**. The test creates the worksheets
   **Orders**, **Order Items**, **Daily Sales Summary** and **Product Sales Summary** if they're missing.
4. Click **Turn sync on**. Every existing order is queued automatically (also when you later switch to a different spreadsheet).
5. Rows appear over the next few minutes. **Sync all past orders** re-sends everything at any time (safe: rows are updated, never duplicated).

### How the sync works
- Every order insert, update or delete queues the order id. This happens in the database and never slows checkout.
- A background job runs every minute and sends queued orders to the sheet:
  - Rows are matched by **Order ID** (column A) in the Orders sheet and by **Order Item ID** (`<order id>:<n>`) in Order
    Items, so changes update the existing row and nothing is duplicated.
  - Cancelled, refunded and failed-payment orders stay in the sheet with their status, and the **Sales Status**
    column shows `Cancelled`, `Refunded` or `Payment failed`.
  - The two summary sheets are rebuilt from the database on each run. **The database is always the source of truth**,
    so manual edits to synced rows are overwritten.
- Failures (Google outage, sharing removed, quota) are retried automatically with increasing delays (1 min up to 1 hour).
  The settings page shows the last successful sync, pending and failing counts, the last error and a 30-day log.
  **Sync now** forces an immediate run and retries failed orders.
- Text cells that start with `=`, `+`, `-` or `@` are written as plain text, so a customer can't inject a formula.

---

## Configuration reference

| Where | Name | Who sets it | Purpose |
|---|---|---|---|
| Supabase edge secret | `GOOGLE_SERVICE_ACCOUNT_JSON` | Business owner (step B) | Google Sheets API access. Optional: everything else works without it. |
| Supabase Vault | `bsuite_dispatch_secret` | Migration (automatic) | Authenticates the background sync job to the worker. |
| Supabase Vault | `protocol_session_secret` | Already exists | Signs admin sessions (reused). |
| `bsuite_config.enabled` | `true` | Migration | Feature flag. `update bsuite_config set enabled = false;` hides and disables the whole suite. |
| `bsuite_config.function_base_url` | `https://<ref>.supabase.co/functions/v1` | Migration / settings page | Where the background job calls the worker. |

Edge functions get `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` automatically.

## Security model

- All Business Management data goes through the `business-admin` edge function using the service role, after the
  admin session token has been verified server-side. The new tables have RLS enabled with **no** client policies and
  revoked grants, so the anon key can't read sellers, adjustments, queue or config.
- Customer data in the suite (names, phones, addresses) is only returned to an authenticated admin whose password has
  been rotated.
- **Orders are admin-only.** The existing Orders, Inventory and Sales Analytics screens load and change orders
  through `business-admin`. These core order actions work even if the Business Management flag is turned off.
  Checkout inserts with a browser-generated id and never reads the row back. After step 5, the `orders` table
  accepts only inserts of new, unpaid orders from the public key. Order tracking keeps working through the existing
  `get_order_details` function. A test (`src/lib/ordersAccess.test.ts`) fails if browser code ever reads `orders`
  directly again.
- **Stock-safe order actions everywhere.** Confirming an order (in the Orders screen, Sales Records or Telegram)
  locks stock, refuses if anything is short, and deducts in one transaction. Cancelling a confirmed or processing
  order restocks it the same way.
- **Still open, separate from orders:** other tables (`products`, `product_variations`, `promo_codes`, …) are
  still written by the admin screens with the public key. Moving those behind the edge function is the same pattern
  and a follow-up.

## Accuracy rules (how numbers are computed)

- **Revenue** = order total *including shipping* (what the customer paid). Subtotal, discounts and shipping are
  shown separately.
- **Revenue with a product filter** = only the matching line subtotals, so a multi-product order never counts its
  other items.
- **Cancelled orders, refunded payments and failed payments** are excluded from all sales figures, but stay visible
  in Sales Records and exports, labelled `Cancelled`, `Refunded` or `Payment failed`.
- **Prices are historical**: each line uses the price stored on the order at checkout, never the current catalog price.
- **Time zone**: Asia/Manila (UTC+8) for every date filter, chart bucket and export. Weeks start on Monday.
- **Growth %** is not shown when the comparison period had no sales. It shows "New" or "No sales" instead.
- **Inventory planning** figures are estimates from the selected look-back window and are labelled as such.
  With too little history, a message is shown instead of recommendations.

## Stock editing & concurrency

**Save all changes** sends every edited row to one database function (`bsuite_bulk_update_stock`). That
function:
- locks the affected rows in the same order the order-confirmation flow uses, so the two can't deadlock;
- applies everything or nothing;
- writes the activity log.

How the two edit modes behave:
- **Set new count** is rejected with a clear message if stock changed since the page loaded (for example, an order
  was confirmed in the meantime). Your edits are kept so you can review them and save again.
- **Add received** is always applied on top of the current stock.
- Negative, non-whole and out-of-range values are rejected both in the browser and in the database.

## Tests

```bash
npx vitest run src/lib/business src/components/business   # analytics, dates, Excel, Sheets planning, launcher
npx tsc -p tsconfig.app.json --noEmit
npx vite build
```
