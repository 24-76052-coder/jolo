# Project structure

This is a native PHP 8 + MySQL application. There is no build step and no
package manager; every file under the project root is served directly by
Apache, except the folders denied in `.htaccess`.

## Top level

| Path | Purpose |
| --- | --- |
| `index.php` | Root redirect to the shared customer and administrator sign-in page. |
| `.htaccess` | URL rewrites and access rules (blocks `backend/`, `database/`, `vendor/`). |
| `README.md` | Setup, configuration, and behaviour reference. |
| `docs/` | Architecture and database notes. Not served over HTTP. |
| `auth/` | Sign-in pages: administrator (`login.php`) and customer (`customer-*.html`, `forgot-password.html`). |
| `admin/` | Admin modules. Each module is a folder with one `index.html`. `_guard.php` enforces the admin role. |
| `website/` | Public storefront and customer-only pages. `_guard.php` protects account/checkout/success. |
| `backend/` | All server-side PHP. Only `backend/api/index.php` executes over HTTP. |
| `shared/assets/` | CSS, JavaScript, and images shared by the pages. |
| `uploads/` | User-uploaded images (products, categories, promotions, profiles). |
| `database/` | Canonical schema, upgrade scripts, and private backups. |

## Backend layers

A request flows in one direction:

```text
HTTP /api/...  ->  backend/api/index.php  ->  backend/api/routes.php
               ->  backend/actions/<area>/<name>.php   (thin wrapper)
               ->  backend/controllers/<Area>Controller.php
               ->  backend/models/*, backend/services/*
               ->  MySQL
```

| Folder | Rule of thumb |
| --- | --- |
| `backend/api/` | Front controller and the single route table. Add a route here, then create its action file. |
| `backend/actions/` | One small file per route. It only calls a controller method. |
| `backend/controllers/` | Request validation, authorization, and response shaping. |
| `backend/models/` | Read/write SQL for one area. No HTML, no redirects. |
| `backend/services/` | Multi-step business rules and transactions (orders, carts, payments, analytics). |
| `backend/middleware/` | Session, CSRF, and role checks. |
| `backend/helpers/` | Cross-cutting helpers: URLs, JSON responses, settings, audit logging. |
| `backend/validation/` | Shared input validation rules. |
| `backend/config/` | Database credentials, `.env` loader, paths, and payment secrets. |
| `backend/includes/bootstrap.php` | Single bootstrap: config, helpers, middleware, models, services. |
| `backend/scripts/` | CLI-only setup and migration helpers. Never reachable over HTTP. |

## Front-end layers

| Folder | Rule of thumb |
| --- | --- |
| `shared/assets/js/constants.js` | `TrippersConfig`: deployment base path, routes, status lists, portals. Load this first. |
| `shared/assets/js/api.js` | `TrippersAPI`: every JSON request. Add new endpoints here. |
| `shared/assets/js/data-store.js` | `TrippersData`: shared cache for products, orders, settings, and the guest cart. |
| `shared/assets/js/ui.js` | `TrippersUI`: toasts, dialogs, and formatting helpers. |
| `shared/assets/js/page.js` | Per-page bootstrap for admin pages. |
| `shared/assets/js/shell.js` | Admin sidebar and top bar. |
| `shared/assets/js/theme.js` | Light/dark toggle for admin and customer pages. |
| `shared/assets/js/appearance.js` | Nine appearance presets for admin and customer pages. |
| `shared/assets/js/admin/` | One script per admin module. |
| `shared/assets/js/website/` | Customer storefront scripts. `site.js` owns the menu, cart, and modal. |

CSS is layered, and load order matters:

1. `theme.css` (shared tokens and light mode)
2. Page CSS (`website/site.css` or `website/checkout.css`)
3. `website/customer.css`
4. `website/customer-redesign.css`
5. `website/premium.css`
6. `website/customer-typography.css`
7. `typography-refresh.css` (shared last-loaded type layer)
8. `website/customer-polish.css` (customer-only final refinements)

Admin pages use `appearance.css`, `manage.css`, and their module CSS
instead of the website layers. Do not load website CSS in admin pages or
vice versa.

## Where to add things

- **New API endpoint:** add a route in `backend/api/routes.php`, an action in
  `backend/actions/<area>/`, a controller method, and (if it touches SQL) a
  model method. Add the browser wrapper in `shared/assets/js/api.js`.
- **New admin page:** create `admin/<module>/index.html`, add its nav entry in
  `shared/assets/js/shell.js`, its script in `shared/assets/js/admin/`, and a
  matching route/controller when it needs data.
- **In-store sale:** `/admin/pos/` uses the existing `POST /api/orders` and
  payment endpoints. It stores counter sales in the same orders, inventory,
  and payments tables used by the rest of the application.
- **New customer section:** edit `website/index.html` (or `menu.html`) and the
  matching renderer in `shared/assets/js/website/site.js`. Keep IDs used by
  `site.js` intact.
- **New database change:** add a new dated SQL file under
  `database/migrations/`, and update `database/migrations/trippers_coffee_db.sql`
  so fresh installs match. Move one-time scripts to
  `database/migrations/archive/` after they have been applied everywhere.

## Conventions

- PHP: `declare(strict_types=1);`, PDO prepared statements, JSON responses
  through `respond()` / `fail()`.
- JavaScript: IIFE modules that expose one `window.Trippers*` object. No
  bundler, no imports.
- Every mutating API call requires the `X-CSRF-Token` header.
- Comments describe intent and constraints; avoid restating the code.

## Documentation index

- `docs/DATABASE_REVIEW.md` — historical 21-table audit and current 14-table
  shape.
- `docs/SCHEMA_SIMPLIFICATION_PLAN.md` — the applied Phase 1 merge plan.
