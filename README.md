# Trippers Coffee · three connected workspaces

A black-and-gold Trippers Coffee storefront, counter POS, and admin workspace built with semantic HTML, CSS, and vanilla JavaScript. A small Node.js server provides accounts, sessions, role checks, and one shared data source for products, inventory, orders, and attendance. No build step or framework is required.

## Run it

```bash
npm start
```

Then visit `http://localhost:4173`. The server listens on `127.0.0.1`; set `PORT` to use another port. Data is written to `data/store.js` automatically. Delete that file while the server is stopped to reset the demo.

You can also double-click the root `index.html` (or `website/index.html`) to preview the customer site without starting Node. The storefront falls back to the seeded catalog in `shared/js/catalog.js` for browsing and cart previews; checkout and the Admin/Cashier portals still require the Node server.

| Workspace | URL | Access |
| --- | --- | --- |
| Customer website | `/` | Public, guest checkout |
| Admin sign in | `/admin/login.html` | Admin account only |
| Admin dashboard | `/admin/dashboard.html` | Admin session required |
| Cashier sign in | `/cashier/login.html` | Cashier account only |
| Counter POS | `/cashier/pos.html` | Cashier session required |

Server-side page guards redirect unauthorized users to the correct portal sign-in page.

## Roles and demo accounts

There are exactly two management roles: **admin** and **cashier**. Only an admin can create, edit, suspend, or delete cashier accounts; public staff registration has been removed.

| Role | Username | Email | Password |
| --- | --- | --- | --- |
| Admin | `admin` | `admin@tripperscoffee.com` | `admin123` |
| Cashier | `cashier` | `cashier@tripperscoffee.com` | `cashier123` |

Each sign-in page has a demo-fill button. A cashier account cannot sign in through the admin portal, and an admin account cannot sign in through the cashier portal.

### What each workspace can do

- **Customer website** — a pickup-first coffee shop: browse the shared menu, filter by category, search, see best sellers and promotions, customize items, use the cart drawer or cart page, check out as a guest by choosing a branch and pickup time, and review the confirmation page. No delivery, customer account, or loyalty program.
- **Cashier** — take orders at the POS, customize items, accept cash/card/mobile payments, print receipts, work the live order queue, view personal transaction history, time in/out, and update their own profile and password. Cashiers cannot edit prices, inventory, accounts, or sensitive reports.
- **Admin** — dashboard, product catalog, inventory adjustments, all orders, cashier account management, sales reports, attendance review, store settings, system health, and audit trail.

## Shared data

All three workspaces read and write the same server-side store:

- `trippersProducts`, `trippersAdminInventory`, and `trippersProductStatus` power the website menu, admin catalog, and POS. Admin catalog edits appear on the website and POS immediately.
- `trippersOrders` receives both online guest checkout orders and POS sales. A sale decrements stock server-side and records an inventory movement.
- `trippersAttendance` holds time-in/time-out records. Cashiers only see their own records; admins see the team.
- `trippersSettings` holds tax and delivery defaults; admin-only platform settings include maintenance mode.

Initial products come from `shared/js/catalog.js`. The browser keeps a local mirror in `localStorage` (`trippersDataMirrorV2`) for guest pages, but the server store is authoritative for management actions.

## Order flow

`New → Confirmed → Preparing → Ready for Pickup → Out for Delivery → Delivered`, plus `Completed` and `Cancelled`.

Online orders start at `New`; POS sales start at `Preparing`. Admin and cashier can advance active orders through the status flow via `/api/orders/:id`. Terminal statuses are `Delivered`, `Completed`, and `Cancelled`.

## Project map

```text
server.js                         Static server, page guards, sessions, and API
website/
  index.html                      Home, best sellers, categories, promotions
  menu.html                       Full catalog with search and sorting
  cart.html                       Cart review and checkout handoff
  checkout.html                   Guest checkout
  order-success.html              Confirmation from local order record
  css/site.css, css/checkout.css
  js/site.js, js/checkout.js
admin/
  login.html                      Admin-only sign in
  dashboard.html                  Live metrics and recent activity
  products.html                   Shared catalog editor
  inventory.html                  Stock levels and movement history
  orders.html                     All online and in-store orders
  cashiers.html                   Cashier account management
  reports.html                    Sales and product reports
  attendance.html                 Team shift records
  settings.html                   Store settings, profile, system health, audit
  css/admin.css, js/*.js
cashier/
  login.html                      Cashier-only sign in
  pos.html                        Counter POS and live queue
  orders.html                     Current orders
  history.html                    Personal transaction history
  attendance.html                 Personal time clock
  settings.html                   Personal profile and password
  css/pos.css, css/queue.css, js/*.js
shared/
  css/theme.css                   Theme tokens and toggles
  css/manage.css                  Shared management components
  css/login.css                   Sign-in extras
  images/trippers-logo.svg        Shared logo
  js/catalog.js                   Seed catalog and categories
  js/constants.js                 Status flow, helpers, portal routes
  js/api.js                       Browser API client
  js/data-store.js                Shared state and local mirror
  js/auth.js, js/page.js          Role guards and page bootstrap
  js/shell.js, js/ui.js           Portal shell and UI helpers
  js/login.js                     Portal sign-in behavior
data/store.js                     Server-managed store (do not link from HTML)
```

## API overview

Public: `GET /api/catalog`, `POST /api/orders` with `channel: "online"`, `POST /api/auth/forgot`, `GET /api/health`.

Authenticated (admin or cashier): `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/state`, `POST /api/orders` with `channel: "pos"`, `PATCH /api/orders/:id`, `GET /api/attendance`, `POST /api/attendance`, `PATCH /api/profile`.

Admin only: `GET/POST /api/users`, `PATCH/DELETE /api/users/:id`, `GET /api/audit`, `GET /api/system/overview`, `GET/PATCH /api/settings`.

Mutating requests require the CSRF cookie/header pair. Sessions use `HttpOnly`, `SameSite=Lax` cookies; passwords are hashed with scrypt and unique salts. Login attempts are rate limited. This is a demo platform — use HTTPS, a real database, and a production auth provider before handling real transactions.

Product photography uses Unsplash URLs and typography uses Google Fonts. Replace those URLs with your own assets for a production launch.
