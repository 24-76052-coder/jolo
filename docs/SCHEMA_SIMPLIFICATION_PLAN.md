# Schema simplification plan — `trippers_coffee_db`

**Status:** Phase 1 is applied. The live database now has 14 tables (down from 21).
Backup: `database/backups/trippers_coffee_db_before_simplification_20261127.sql`.
**Applied on:** 2026-11-27. Migration: `database/migrations/archive/simplify_schema.sql`
followed by `database/migrations/archive/simplify_schema_drop.sql`; all affected PHP files were updated and
verified with `php -l` plus smoke tests on a clone of the database.
**Goal:** reduce visual/structural clutter without losing transaction history or breaking the app.

## Reality check

21 tables is normal for a shop with customers, POS orders, inventory, suppliers, analytics and audit logs. The tables that are genuinely redundant are the **1-to-1 satellites** (one row per parent) and the **separate log tables that overlap** with the audit log. Those are safe to fold into their parents. Many-to-many history tables (`order_items`, `inventory_transactions`, `attendance`) should stay as tables — turning them into JSON columns would make reporting and locking harder, not easier.

Do **not** rename tables just to group them in the phpMyAdmin sidebar: that changes every SQL query in `backend/` for a purely cosmetic result.

## Phase 1 — safe merges: 21 → 14 tables

These remove only tables that are effectively one row per parent or that duplicate the audit trail. Backfill is small (the largest source table has 7 rows) and `cart_items` is empty.

| # | Remove | Fold into | New column(s) | PHP files to update |
| --- | --- | --- | --- | --- |
| 1 | `user_preferences` | `users` | `theme_id`, `preferences_json` | `backend/helpers/App.php`, `backend/controllers/AuthController.php`, `backend/controllers/SettingsController.php` |
| 2 | `website_analytics_order_attribution` | `orders` | `visitor_id CHAR(36) NULL` | `backend/services/OrderService.php`, `backend/services/WebsiteAnalyticsService.php` |
| 3 | `order_status_history` | `audit_logs` | `entity_type`, `entity_id`, `old_value`, `new_value` | `backend/controllers/OrderController.php`, `backend/scripts/migrate_admin_modules.php` |
| 4 | `customer_carts`, `cart_items` | `users` | `cart_json LONGTEXT NULL` | `backend/models/CartModel.php`, `backend/services/CartService.php`, `backend/services/OrderService.php` |
| 5 | `inventory` | `products` | `stock_quantity`, `low_stock_threshold` | ~15 files, all mechanical `JOIN inventory` → `products` column changes (see list below) |
| 6 | `stock_in_items` | `stock_in` | `items_json LONGTEXT NULL` | `backend/controllers/StockInController.php`, `backend/models/SupplierModel.php`, `backend/scripts/migrate_admin_modules.php` |

### 1. Preferences into `users`

```sql
ALTER TABLE users
  ADD COLUMN theme_id VARCHAR(40) NOT NULL DEFAULT 'espresso-gold',
  ADD COLUMN preferences_json LONGTEXT NULL;

UPDATE users u LEFT JOIN user_preferences p ON p.user_id = u.id
SET u.theme_id = COALESCE(p.theme_id, u.theme_id),
    u.preferences_json = p.preferences_json;

ALTER TABLE users ADD CONSTRAINT chk_users_preferences_json
  CHECK (preferences_json IS NULL OR JSON_VALID(preferences_json));
```

Code: `user_pref_theme()` / `user_pref_preferences()` in `App.php` now read `users`; the insert in `AuthController.php` disappears (defaults cover it); `SettingsController.php` updates the `users` row directly.

### 2. Order attribution into `orders`

```sql
ALTER TABLE orders ADD COLUMN visitor_id CHAR(36) NULL;
UPDATE orders o JOIN website_analytics_order_attribution a ON a.order_id = o.id
SET o.visitor_id = a.visitor_id;
CREATE INDEX idx_orders_visitor ON orders(visitor_id);
```

Code: `OrderService.php` sets `visitor_id` on insert; `WebsiteAnalyticsService.php` reads `orders.visitor_id` instead of the attribution table.

### 3. Status history into `audit_logs`

```sql
ALTER TABLE audit_logs
  ADD COLUMN entity_type VARCHAR(40) NULL,
  ADD COLUMN entity_id BIGINT UNSIGNED NULL,
  ADD COLUMN old_value VARCHAR(40) NULL,
  ADD COLUMN new_value VARCHAR(40) NULL;

INSERT INTO audit_logs
  (user_id, action, target, details, created_at, entity_type, entity_id, old_value, new_value)
SELECT h.changed_by, 'order.status_changed', o.order_number,
       COALESCE(h.note, ''), h.created_at, 'order', h.order_id, h.old_status, h.new_status
FROM order_status_history h JOIN orders o ON o.id = h.order_id;

CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at);
```

Code: `OrderController.php` writes status changes through `audit()` with the new fields and reads history by filtering `action = 'order.status_changed'`; `migrate_admin_modules.php` stops creating `order_status_history`. The order-detail endpoint keeps returning the same oldStatus/newStatus/changedBy shape.

### 4. Cart into `users`

```sql
ALTER TABLE users ADD COLUMN cart_json LONGTEXT NULL;
-- cart_items has 0 rows and customer_carts has 1 row, so no JSON aggregation is needed.
-- If rows existed, build the JSON array in PHP and write it per user here.
ALTER TABLE users ADD CONSTRAINT chk_users_cart_json
  CHECK (cart_json IS NULL OR JSON_VALID(cart_json));
```

Store lines as `[{ "product_id": 12, "quantity": 2, "options": {...}, "variant_hash": "...", "notes": "" }]`.
Concurrency: `CartService::add()` currently locks cart-item rows with `FOR UPDATE`. After the merge it must lock the **user row** (`SELECT cart_json FROM users WHERE id=? FOR UPDATE`), rewrite the whole array inside the existing transaction, then write it back. Validation against `products`/`inventory` stays unchanged.

### 5. Inventory into `products`

```sql
ALTER TABLE products
  ADD COLUMN stock_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN low_stock_threshold INT UNSIGNED NOT NULL DEFAULT 5;

UPDATE products p LEFT JOIN inventory i ON i.product_id = p.id
SET p.stock_quantity = COALESCE(i.quantity, 0),
    p.low_stock_threshold = COALESCE(i.low_stock_threshold, 5);
```

Files to update (all `JOIN inventory` / `UPDATE inventory` → `products` columns):

- `backend/services/OrderService.php` (lines 37, 74)
- `backend/services/CartService.php` (lines 20, 107, 151, 264)
- `backend/controllers/InventoryController.php` (lines 17, 32)
- `backend/controllers/SystemController.php` (lines 44, 49, 63)
- `backend/controllers/StockInController.php` (lines 43, 91)
- `backend/controllers/ReportController.php` (line 49)
- `backend/controllers/DashboardController.php` (lines 20, 25)
- `backend/models/CatalogModel.php` (lines 20, 46)
- `backend/models/AnalyticsReportModel.php` (lines 144-145)
- `backend/models/ForecastReportModel.php` (line 53)
- `backend/scripts/migrate_trippers_menu.php` (lines 117, 122)

`inventory_transactions` stays — it is the stock movement history and must remain row-based.

### 6. Stock-in lines into `stock_in`

```sql
ALTER TABLE stock_in ADD COLUMN items_json LONGTEXT NULL;

UPDATE stock_in s
SET items_json = (
  SELECT CONCAT('[', GROUP_CONCAT(
           JSON_OBJECT('product_id', product_id, 'quantity', quantity,
                       'cost_per_unit', cost_per_unit, 'line_total', line_total)
           ORDER BY id SEPARATOR ','), ']')
  FROM stock_in_items WHERE stock_in_id = s.id
);

ALTER TABLE stock_in ADD CONSTRAINT chk_stock_in_items_json
  CHECK (items_json IS NULL OR JSON_VALID(items_json));
```

MariaDB 10.4 has `JSON_OBJECT()` and `GROUP_CONCAT()` but no `JSON_TABLE()`, so `SupplierModel.php` must decode `items_json` in PHP instead of joining `stock_in_items`. `StockInController.php` writes the array instead of inserting line rows; the per-product `inventory_transactions` rows it already writes are unchanged.

### End of Phase 1

Drop only after the code updates are deployed and the verification queries pass:

```sql
DROP TABLE user_preferences, website_analytics_order_attribution,
            order_status_history, customer_carts, cart_items,
            inventory, stock_in_items;
```

Resulting 14 tables: `users`, `categories`, `products`, `suppliers`, `stock_in`, `inventory_transactions`, `attendance`, `audit_logs`, `orders`, `order_items`, `payments`, `promotions`, `system_settings`, `website_analytics_events`.

## Phase 2 — optional, 14 → 11 tables

Do this only if 14 still feels too many; each step needs a reporting rewrite.

| Remove | Fold into | How | Cost |
| --- | --- | --- | --- |
| `promotions` | `system_settings` | Store array under setting key `promotions` (0 rows today). | Rewrite `PromotionController.php`, promotion API and report branch. |
| `website_analytics_events` | `audit_logs` | Rename conceptually to a single `events` table with `kind` = audit/analytics, plus `visitor_id`, `session_id`, `event_type`, `product_id`, `order_id`. | Rewrite `WebsiteAnalyticsService.php`, `AnalyticsReportModel.php`, `AuditModel.php`, `App::audit()`. Dedup rule `uq_analytics_order_event` must be kept as a unique index. |
| `stock_in` | `inventory_transactions` | Add `supplier_id`, `reference`, `items_json` to restock movements (the 5 restock rows already exist). | Rewrite `StockInController.php` and `SupplierModel.php`; receipt-level notes/total live on the movement row. |

Final 11 tables: `users`, `categories`, `products`, `suppliers`, `inventory_transactions`, `attendance`, `audit_logs`/`events`, `orders`, `order_items`, `payments`, `system_settings`.

## Explicitly not recommended

- **`order_items` → JSON on orders.** It is the sales history used by reports and order detail; JSON would lose per-line FK integrity and make reporting painful.
- **`payments` → orders.** It is 1:1 today, but provider references, refunds and status changes are likely to become 1:many. Keep the separation.
- **`attendance`, `suppliers`, `categories` → settings JSON.** They are small master/time-series data with real FKs; folding them saves 3 tables but removes validation.
- **Renaming tables for sidebar grouping.** Cosmetic only, breaks every query.

## Migration runbook

1. Back up: `mysqldump --host=127.0.0.1 --port=3306 --user=root --single-transaction --routines --triggers --events --no-tablespaces --result-file=database/backups/trippers_coffee_db_before_simplification.sql trippers_coffee_db`.
2. Pause order/cart writes (maintenance mode already exists in `system_settings`).
3. Add new columns, backfill, add checks/indexes — in a transaction where possible; DDL auto-commits in MariaDB, so verify after each statement.
4. Update the PHP files listed above, then smoke-test: browse catalog, add to cart, checkout, POS order, stock-in, inventory adjust, preferences, audit and analytics reports.
5. Verify counts: `SELECT COUNT(*) FROM <old>` vs. row counts embedded in new JSON columns; `SELECT COUNT(*) FROM orders WHERE visitor_id IS NULL` vs. old attribution count; audit rows with `action='order.status_changed'` = 7.
6. Only then `DROP TABLE` the old tables. Keep the backup until the next day's traffic is verified.

## Outcome / next step

- **Option A (chosen):** Phase 1 only (21 → 14) — applied and verified.
- **Option B:** Phases 1 + 2 (21 → 11) — still available if the remaining three tables feel like clutter.
- **Option C:** keep the normalized design — no longer applicable unless the database is restored from backup.

Post-migration verification on the live database: 14 tables, 7 status changes in
`audit_logs`, 5 stock-in receipts with valid `items_json`, 47 products with stock
on the product row, valid `cart_json`, and passing cart add/update/remove smoke
tests on a database clone.
