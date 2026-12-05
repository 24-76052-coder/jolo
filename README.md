# Trippers Coffee

Trippers Coffee is a responsive customer storefront and administrator system built with native PHP, PDO/MySQL, HTML, CSS, and vanilla JavaScript. It uses Bootstrap 5 and Bootstrap Icons from CDN. There is no Node, React, Laravel, Firebase, or other application framework in the live system.

The application is organized into small server-side layers and front-end modules. Product, category, inventory, supplier, promotion, customer, staff, order, payment, attendance, preference, and audit data live in MySQL. Authentication is session-based, role/status checks are re-read from MySQL on every request, and mutating API requests require a CSRF token.

## Run with XAMPP

1. Keep this project folder as `C:\xampp2\htdocs\trippers coffee`. The folder name contains a space; all internal URLs are generated from the current URL, so the space is handled automatically.
2. Start Apache and MySQL in the XAMPP Control Panel.
3. Open phpMyAdmin at `http://localhost/phpmyadmin/` and import `database/migrations/trippers_coffee_db.sql`. Reimporting does not drop existing data.
4. Database defaults are `127.0.0.1`, database `trippers_coffee_db`, user `root`, and an empty password. If yours differ, create a private `.env` file in the project root (it is git-ignored) with any of `TRIPPERS_DB_HOST`, `TRIPPERS_DB_PORT`, `TRIPPERS_DB_NAME`, `TRIPPERS_DB_USER`, and `TRIPPERS_DB_PASSWORD` on separate `KEY=value` lines.
5. Run `php backend/scripts/migrate_trippers_menu.php` to install the six current menu categories, product sizes, and 37 menu items. It is safe to rerun.
6. For an upgraded database, run the other CLI-only helpers with the same PHP executable:
   - `php backend/scripts/migrate_product_extras.php`
   - `php backend/scripts/migrate_user_extras.php`
   - `php backend/scripts/migrate_enhancements.php`
   - `php backend/scripts/migrate_admin_modules.php`
   - `php backend/scripts/migrate_promotion_image.php`
   - `php backend/scripts/migrate_analytics_reports.php` (enables Reports Center event tracking)
7. Create or repair the admin account. Set `TRIPPERS_ADMIN_NAME`, `TRIPPERS_ADMIN_EMAIL`, and `TRIPPERS_ADMIN_PASSWORD` (at least 12 characters), then run `php backend/scripts/create_admin.php`. `TRIPPERS_ADMIN_USERNAME` is optional and defaults to `admin`.
8. Open `http://localhost/trippers%20coffee/`; the root opens the shared sign-in page. Customers continue to the storefront after sign-in, while administrators go to the dashboard.

The API health check is `http://localhost/trippers%20coffee/api/health`. A connected response confirms PHP can reach MySQL. If it fails, verify the database credentials, PDO MySQL support, and that Apache allows `.htaccess` overrides.

## Configuration

No `.env` file is required for the default XAMPP setup. When you need overrides, create a private `.env` in the project root (git-ignored). Supported keys:

```text
TRIPPERS_DB_HOST=127.0.0.1
TRIPPERS_DB_PORT=3306
TRIPPERS_DB_NAME=trippers_coffee_db
TRIPPERS_DB_USER=root
TRIPPERS_DB_PASSWORD=
TRIPPERS_SMTP_HOST=smtp.gmail.com
TRIPPERS_SMTP_PORT=587
TRIPPERS_SMTP_USER=
TRIPPERS_SMTP_PASSWORD=
TRIPPERS_MAIL_FROM=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=
GOOGLE_ALLOWED_DOMAIN=gmail.com
TRIPPERS_MAIL_FROM=noreply@example.com
```

Password recovery sends a one-hour reset link over authenticated SMTP. Configure `TRIPPERS_SMTP_HOST`, `TRIPPERS_SMTP_PORT`, `TRIPPERS_SMTP_USER`, `TRIPPERS_SMTP_PASSWORD`, and `TRIPPERS_MAIL_FROM` in the private `.env` file. Port 587 with TLS is supported on InfinityFree; for Gmail, use an app password. Until SMTP is configured, the page tells users to contact the store administrator.

Google Sign-In is optional until configured. Set `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` from a Google Cloud OAuth client. `GOOGLE_REDIRECT_URI`
is optional when the app runs at one host (it is derived from the current
request); set it explicitly when the public URL differs from the internal one.
`GOOGLE_ALLOWED_DOMAIN` defaults to `gmail.com`; set it to `*` to allow any
Google account. Never commit real credentials to this repository.

PayMongo GCash is optional. Provide `PAYMONGO_SECRET_KEY`, `PAYMONGO_WEBHOOK_SECRET`, and `PAYMONGO_LIVEMODE` through the server environment, or copy `backend/config/payment_secrets.example.php` to `backend/config/payment_secrets.php` and fill it in. The copy is git-ignored; the example file is the documented template. GCash stays hidden until a valid `sk_test_...` or `sk_live_...` key is present.

Admin bootstrap keys: `TRIPPERS_ADMIN_NAME`, `TRIPPERS_ADMIN_EMAIL`, `TRIPPERS_ADMIN_PASSWORD`, and optional `TRIPPERS_ADMIN_USERNAME`. See the CLI step above.

## Customer accounts

Customers can create an account at `/auth/customer-register.html` with their full name, email, and password, then sign in at `/auth/customer-login.html` with email/password or Google. New accounts are active customer-only accounts and are signed in immediately after registration. Administrators use the same sign-in form with email or username and password, then continue to the dashboard. Email verification and password-reset email delivery are not configured; the forgot-password page directs customers to contact the store administrator. Staff records no longer have sign-in access; they are retained for attendance, sales, and transaction history.

To enable Google Sign-In, create an OAuth client in Google Cloud with an authorized redirect URI matching `GOOGLE_REDIRECT_URI`, then add the keys above to the private `.env` file. If it is not configured, the Google button shows a safe “not configured yet” message on the sign-in page.

## Workspaces and clean URLs

| Area | URL | Access |
| --- | --- | --- |
| Customer and administrator sign-in | `/auth/customer-login.html` | Public |
| Customer registration (email and password) | `/auth/customer-register.html` | Public |
| Forgot password | `/auth/forgot-password.html` | Public one-hour email reset link |
| Customer storefront | `/website/index.html`, `/website/menu.html`, `/website/cart.html` | Public |
| Customer account, checkout, order success | `/website/account.html`, `/website/checkout.html`, `/website/order-success.html` | Customer only |
| Admin modules | `/admin/<module>/` | Admin only |

The former `/staff/...`, `/cashier/...`, and `/admin/cashiers/` routes are retired and return 404. In-store sales are entered from `/admin/pos/`. The persisted `cashier` role value is kept for database compatibility and historical attribution, while the admin panel labels those records **Staff**.

Admin navigation: `dashboard`, `products`, `categories`, `inventory`, `suppliers`, `orders`, `pos`, `customers`, `payments`, `transactions`, `activity-logs`, `reports`, and `settings`. Staff and attendance records remain available for historical attribution and reporting, but their screens are no longer linked in the Admin sidebar. The Admin point of sale creates in-store orders through the same order, inventory, and payment records used by the rest of the system.

Administrator accounts are created only by an administrator or the CLI bootstrap script. Staff records are created from **Staff records** without login credentials. Public registration always creates an active `customer` account; role and status values submitted by a browser are ignored.

## Project layout

```text
auth/                     Administrator and customer sign-in pages
admin/<module>/           Admin module pages; guarded by admin/_guard.php
website/                  Customer storefront pages; guarded where needed
backend/
  api/                    Front controller and generated route table
  actions/                Thin per-route action files
  controllers/            Module controllers called by actions
  models/                 PDO-backed data models and single database factory
  services/               Transactional order and report services
  middleware/             Session, CSRF, and role checks
  helpers/                URL, response, settings, and audit helpers
  validation/             Shared input rules
  config/                 Database credentials and centralized paths
  includes/               Bootstrap loader
  scripts/                CLI-only setup and migration helpers
database/migrations/      Canonical schema plus upgrade scripts (archive/ = already applied)
docs/                     Architecture, database review, and schema notes
shared/assets/
  css/                    Shared, admin, and website styles
  js/                     Shared, admin, and website scripts
  images/                 All live images in one flat folder
uploads/                  products, categories, promotions, profiles
```

Only `backend/api/index.php` is executable over HTTP. All other backend directories and `database/` are denied by `.htaccess`. `uploads/.htaccess` disables indexes and code execution.

See `docs/PROJECT_STRUCTURE.md` for the request flow, layer responsibilities, CSS load order, and where to add new endpoints, pages, or database changes.

## Backend design

- `backend/includes/bootstrap.php` loads configuration, helpers, middleware, models, and services once.
- `backend/models/Database.php` is the only PDO connection factory.
- `backend/api/routes.php` is the single route table; each route delegates to a thin action in `backend/actions/` and then a controller.
- Async requests return JSON with a fresh `csrfToken`. Traditional form requests redirect after success.
- `project_base_path()`, `app_url()`, `asset_url()`, `upload_url()`, and `api_url()` centralize deployment paths. Browser routing is centralized in `shared/assets/js/constants.js`.
- Session cookie: `trippers_session`. CSRF header: `X-CSRF-Token`. CSRF JSON field: `csrfToken`.
- Order totals, option prices, tax, and delivery fees are recalculated server-side. Checkout/POS uses transactions and row locking; browser-submitted totals are never trusted.
- Uploads use validated types and generated names through `backend/config/paths.php`. Existing database image URLs are stored as-is.

## Appearance

The customer site uses a cinematic espresso-and-gold presentation layer with a centralized, customer-only typography system in `shared/assets/css/website/customer-typography.css`: Cormorant Garamond headings, Montserrat body text, and Montserrat Bold buttons across a responsive type scale. The admin dashboard is not affected. Its visible sections are Home, About Us, Menu, Best Sellers, and Contact. Menu categories, products, prices, availability, and best sellers come from MySQL; Best Sellers shows a truthful empty state until completed orders exist. Promotion records remain available to the Promotion API and the Reports Center, but there is no customer-facing promotion section. Nine coordinated theme presets remain available in the shared theme layer. All live images are in the single flat folder `shared/assets/images/`: `logo.png`, `backg.png`, and `favicon.ico`.

## Local verification

Useful checks from the project root:

```powershell
Get-ChildItem -Recurse -File -Filter *.php | ForEach-Object { php -l $_.FullName }
Get-ChildItem shared/assets/js -Recurse -File -Filter *.js | ForEach-Object { node --check $_.FullName }
```

Browser click-through is not automated in this repository. API and page regression can be performed with HTTP requests that submit the `csrfToken` from `/api/auth/me` in the `X-CSRF-Token` header. Password-reset delivery is intentionally a stub: `Password reset delivery is not configured. Contact the store administrator.`

## Reports Center

The admin Reports Center is `/admin/reports/`. It opens in a friendly **What Happened?** summary with actual historical data and a **What's Next?** view with clearly labelled estimates. Both views switch without a page reload. The existing detailed report library (overview, conversion funnel, traffic, sales, products, customers, orders, inventory, payments, staff activity, attendance, and promotions) remains available from **Detailed reports**. Reports and forecasts require the Admin role and query MySQL through prepared PDO statements.

Forecasts come from `/api/reports/forecast?horizon=7|14|30|90`. The model uses the last complete days of paid delivered/completed orders and current stock, excludes today's partial day, applies a capped recent-versus-earlier pace adjustment only when both halves have records, and returns its method with every response. When there are fewer than five paid completed orders or fewer than three sales days, it returns null estimates and an explanation instead of invented values or accuracy scores.

For an existing database, run `php backend/scripts/migrate_analytics_reports.php` once (the full schema also creates these tables for new installs). The helper creates the analytics tables, removes duplicate completed-order events, and adds a unique order/event index. New installs will begin accumulating first-party events after deployment; earlier website visits cannot be reconstructed. Browser IDs are random UUIDs stored locally, page URLs omit query strings, event keys prevent retries from double counting, sign-ins are recorded only after verification, and conversion uses the visitor ID attached to that online order's session.

Revenue includes orders in `Delivered` or `Completed` status whose payment record is `paid`. Average order value is that revenue divided by those orders. Funnel stages use distinct visitor IDs who reached each milestone, the earlier milestones, and the stages in chronological order within the selected period; raw event counts remain separate, stage conversion is current unique visitors divided by the previous stage, and drop-off is the previous count minus the current count. The storefront requires sign-in for cart actions, so the sign-in stage also accepts an authenticated cart addition when no sign-in event was recorded (for example, an already signed-in customer). Inventory quantities and value are current snapshots; stock movement summaries use dated inventory transactions. Historical cart abandonment is not available from the existing cart schema, so the report identifies it as unmeasured rather than estimating it.
