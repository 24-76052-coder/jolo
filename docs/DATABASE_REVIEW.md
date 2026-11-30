# Trippers Coffee database review

> **Post-review update (2026-11-27):** Phase 1 of `SCHEMA_SIMPLIFICATION_PLAN.md`
> has since been applied. Seven satellite tables (`user_preferences`,
> `customer_carts`, `cart_items`, `inventory`, `stock_in_items`,
> `order_status_history`, `website_analytics_order_attribution`) were folded into
> their parent tables and dropped, leaving 14 tables. The inventory below is the
> historical 21-table audit snapshot, kept for reference.

**Audit date:** 2026-11-27  
**Database:** `trippers_coffee_db`  
**Server:** MariaDB 10.4.32  
**Tables:** 21 InnoDB tables  
**Current exact row count:** 651  
**Current review backup:** `database/backups/trippers_coffee_db_before_database_review_20261127.sql`  
**Earlier pre-normalization backup:** `database/backups/trippers_coffee_db_before_normalization_20261127.sql`

## Scope and outcome

Reviewed every table, column, data type, null/default setting, primary and unique key, foreign key, secondary index, check constraint, and row count. The database already contains the requested module relationships: 29 foreign keys were present and no orphan references were found. No table or column is dropped or renamed, and no records are deleted by this cleanup.

The cleanup adds JSON validity constraints to two columns, five verified amount/quantity checks, update timestamps to three mutable tables, and removes one redundant analytics index. Existing data passed these checks. Other indexes and historical snapshot columns remain because they support application queries or preserve transaction history.

During the audit, a new online order appeared with its matching payment, order item, inventory movement, audit entry, and analytics events. These live records were left untouched; the row counts below reflect the current database and can be higher than the pre-change backup.

One additional audit log row appeared during this review after the current review backup was taken. It was left untouched. No migration writes business records.

## Module map

| Module | Tables |
| --- | --- |
| Users & Administration | `users`, `user_preferences`, `attendance`, `audit_logs` |
| Products & Categories | `products`, `categories` |
| Inventory Management | `inventory`, `inventory_transactions` |
| Suppliers & Stock In | `suppliers`, `stock_in`, `stock_in_items` |
| Shopping Cart | `customer_carts`, `cart_items` |
| Orders & Payments | `orders`, `order_items`, `payments`, `order_status_history` |
| Promotions | `promotions` |
| System Settings | `system_settings` |
| Website Analytics | `website_analytics_events`, `website_analytics_order_attribution` |

## Database relationship diagram

```mermaid
erDiagram
  users ||--o{ attendance : records
  users o|--o{ audit_logs : performs
  users ||--o| user_preferences : configures
  users o|--o{ inventory_transactions : acts
  users o|--o{ suppliers : creates
  users ||--o{ stock_in : receives
  users o|--o{ promotions : creates
  users o|--o{ system_settings : updates
  users o|--o{ orders : customer
  users o|--o{ orders : cashier
  users o|--o{ order_status_history : changes
  users ||--o| customer_carts : owns
  categories ||--o{ products : classifies
  products ||--o| inventory : stocks
  products ||--o{ inventory_transactions : moves
  products ||--o{ cart_items : selected_in
  customer_carts ||--o{ cart_items : contains
  suppliers o|--o{ stock_in : supplies
  stock_in ||--o{ stock_in_items : contains
  products ||--o{ stock_in_items : restocked_as
  orders ||--o{ order_items : contains
  products ||--o{ order_items : sold_as
  orders ||--o| payments : paid_by
  orders ||--o{ order_status_history : tracks
  orders o|--o{ inventory_transactions : causes
  orders o|--o{ website_analytics_events : attributed_to
  products o|--o{ website_analytics_events : viewed_in
  users o|--o{ website_analytics_events : identifies
  orders ||--o| website_analytics_order_attribution : attributed_to
```

## Findings and decisions

1. **Core relationships are already enforced.** Product/category, product/inventory, inventory movements/users, supplier/stock-in/items, customer/cart/items, orders/items/payments/status history, preferences/users, attendance/users, and audit/user foreign keys exist. All tested foreign-key references resolved.
2. **Redundant analytics index.** `idx_analytics_order_event(order_id,event_type)` duplicated `uq_analytics_order_event(order_id,event_type)`. The unique index also has `order_id` as its leading column, so it supports the order foreign key. The redundant non-unique index was removed.
3. **JSON integrity gaps.** Existing JSON values are valid. Added checks for `products.included_items` and `payments.metadata_json`; MariaDB already validates the other JSON columns.
4. **Update timestamps.** Added nullable `updated_at` timestamps to `categories`, `attendance`, and `payments`. Existing rows remain `NULL` until a real update occurs.
5. **Cross-field consistency.** Existing rows satisfy the order total, order line, stock-in line, payment amount, and inventory movement arithmetic. New checks make MySQL reject mismatches.
6. **Empty tables and records.** `cart_items` and `promotions` currently have zero rows. One customer cart has no items; this is a valid empty cart. No table is removed.
7. **Existing migration safety.** The analytics migration previously deleted duplicate events before adding a uniqueness constraint. It now preserves records and stops for manual review if duplicates would prevent the constraint.
8. **Historical fields retained.** `order_items.product_name`, prices, and subtotals are order-time snapshots. `order_status_history.order_number` is redundant with `order_id`, but application history reads use it. These columns remain to preserve existing behavior and historical meaning.
9. **Potentially unused user fields.** `users.oauth_provider`, `users.oauth_subject`, and `users.email_verified` have no references in the current PHP/JavaScript source scan. They may be reserved for an OAuth feature. They remain in place until the feature owner confirms they are obsolete.
10. **Naming and normalization.** Tables and columns use snake_case. The role value `cashier` is retained for compatibility with existing PHP. No table or column rename is needed. No column was dropped because none could be proven unused without risking history or application compatibility.
11. **Indexes and query plans.** Existing unique keys prevent duplicate categories, products, carts, payment-per-order rows, attendance-per-day, cart variants, and analytics events. `EXPLAIN` uses indexes for catalog, customer orders, order history, and stock-in reads. The inventory and analytics tables are small enough that scans are currently cheaper; no additional index is warranted at their current sizes.

## Safe migration applied

`database/migrations/archive/normalize_integrity.sql` is repeatable on the inspected MariaDB version. It conditionally adds the JSON and amount/quantity checks and three timestamps, and drops the analytics index only when both index definitions match exactly. It does not delete rows, drop tables, or remove columns.

`backend/scripts/migrate_analytics_reports.php` was also changed so future runs no longer delete analytics rows to resolve duplicates.

## Backup and restore

The current pre-review backup is `database/backups/trippers_coffee_db_before_database_review_20261127.sql`. The folder is Git-ignored because a dump contains customer and account data. In XAMPP, create another backup with `mysqldump --host=127.0.0.1 --port=3306 --user=root --single-transaction --routines --triggers --events --no-tablespaces --result-file=database/backups/trippers_coffee_db_backup.sql trippers_coffee_db`. Restore through phpMyAdmin’s Import tab or with `mysql -u root trippers_coffee_db < backup.sql` after selecting the intended database.

## Full live schema inventory

### `attendance` — 2 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `cashier_id` `bigint(20) unsigned` NOT NULL
- `shift_date` `date` NOT NULL
- `time_in` `datetime` NULL — default `NULL`
- `time_out` `datetime` NULL — default `NULL`
- `status` `varchar(30)` NOT NULL — default `'On time'`
- `notes` `varchar(500)` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NULL — on update current_timestamp(), default `NULL`

**Indexes**

- `idx_attendance_date` (shift_date) — non-unique
- `PRIMARY` (id) — unique
- `uq_attendance_cashier_day` (cashier_id, shift_date) — unique

**Foreign keys**

- `fk_attendance_cashier`: `cashier_id` → `users.id` (delete `RESTRICT`)

### `audit_logs` — 284 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `user_id` `bigint(20) unsigned` NULL — default `NULL`
- `action` `varchar(80)` NOT NULL
- `target` `varchar(190)` NULL — default `NULL`
- `details` `varchar(1000)` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`

**Indexes**

- `idx_audit_created` (created_at) — non-unique
- `idx_audit_user_created` (user_id, created_at) — non-unique
- `PRIMARY` (id) — unique

**Foreign keys**

- `fk_audit_user`: `user_id` → `users.id` (delete `SET NULL`)

### `cart_items` — 0 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `cart_id` `bigint(20) unsigned` NOT NULL
- `product_id` `bigint(20) unsigned` NOT NULL
- `quantity` `int(10) unsigned` NOT NULL — default `1`
- `options_json` `longtext` NULL — default `NULL`
- `variant_hash` `char(64)` NOT NULL
- `notes` `varchar(500)` NULL — default `NULL`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `idx_cart_items_product` (product_id) — non-unique
- `PRIMARY` (id) — unique
- `uq_cart_item_variant` (cart_id, product_id, variant_hash) — unique

**Foreign keys**

- `fk_cart_items_cart`: `cart_id` → `customer_carts.id` (delete `CASCADE`)
- `fk_cart_items_product`: `product_id` → `products.id` (delete `CASCADE`)

**Checks**

- `options_json`: `json_valid(`options_json`)`

### `categories` — 12 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `name` `varchar(80)` NOT NULL — UNIQUE
- `slug` `varchar(90)` NOT NULL — UNIQUE
- `description` `varchar(500)` NULL — default `NULL`
- `is_active` `tinyint(1)` NOT NULL — default `1`
- `sort_order` `int(11)` NOT NULL — default `0`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NULL — on update current_timestamp(), default `NULL`

**Indexes**

- `idx_categories_active_order` (is_active, sort_order) — non-unique
- `PRIMARY` (id) — unique
- `uq_categories_name` (name) — unique
- `uq_categories_slug` (slug) — unique

### `customer_carts` — 1 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `customer_id` `bigint(20) unsigned` NOT NULL — UNIQUE
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `PRIMARY` (id) — unique
- `uq_customer_carts_customer` (customer_id) — unique

**Foreign keys**

- `fk_customer_carts_user`: `customer_id` → `users.id` (delete `CASCADE`)

### `inventory` — 47 rows

**Columns**

- `product_id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY
- `quantity` `int(10) unsigned` NOT NULL — default `0`
- `low_stock_threshold` `int(10) unsigned` NOT NULL — default `5`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `PRIMARY` (product_id) — unique

**Foreign keys**

- `fk_inventory_product`: `product_id` → `products.id` (delete `RESTRICT`)

### `inventory_transactions` — 13 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `product_id` `bigint(20) unsigned` NOT NULL
- `user_id` `bigint(20) unsigned` NULL — default `NULL`
- `order_id` `bigint(20) unsigned` NULL — default `NULL`
- `transaction_type` `enum('restock','adjustment','sale','return','initial')` NOT NULL
- `quantity_change` `int(11)` NOT NULL
- `previous_stock` `int(10) unsigned` NOT NULL
- `new_stock` `int(10) unsigned` NOT NULL
- `notes` `varchar(500)` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`

**Indexes**

- `fk_inventory_tx_order` (order_id) — non-unique
- `fk_inventory_tx_user` (user_id) — non-unique
- `idx_inventory_tx_product_date` (product_id, created_at) — non-unique
- `PRIMARY` (id) — unique

**Foreign keys**

- `fk_inventory_tx_order`: `order_id` → `orders.id` (delete `SET NULL`)
- `fk_inventory_tx_product`: `product_id` → `products.id` (delete `RESTRICT`)
- `fk_inventory_tx_user`: `user_id` → `users.id` (delete `SET NULL`)

**Checks**

- `chk_inventory_tx_delta`: quantity_change = cast(new_stock as signed) - cast(previous_stock as signed)

### `orders` — 3 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `order_number` `varchar(32)` NOT NULL — UNIQUE
- `idempotency_key` `varchar(80)` NOT NULL — UNIQUE
- `customer_id` `bigint(20) unsigned` NULL — default `NULL`
- `cashier_id` `bigint(20) unsigned` NULL — default `NULL`
- `channel` `enum('online','pos')` NOT NULL
- `customer_name` `varchar(120)` NOT NULL
- `customer_email` `varchar(190)` NULL — default `NULL`
- `customer_phone` `varchar(40)` NULL — default `NULL`
- `fulfillment` `enum('Pickup','Delivery')` NOT NULL — default `'Pickup'`
- `delivery_address` `varchar(500)` NULL — default `NULL`
- `order_note` `varchar(1000)` NULL — default `NULL`
- `subtotal` `decimal(10,2)` NOT NULL
- `tax_amount` `decimal(10,2)` NOT NULL — default `0.00`
- `delivery_fee` `decimal(10,2)` NOT NULL — default `0.00`
- `total_amount` `decimal(10,2)` NOT NULL
- `order_status` `enum('New','Confirmed','Preparing','Ready for Pickup','Out for Delivery','Delivered','Completed','Cancelled')` NOT NULL — default `'New'`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `idx_orders_cashier_date` (cashier_id, created_at) — non-unique
- `idx_orders_channel_date` (channel, created_at) — non-unique
- `idx_orders_customer_date` (customer_id, created_at) — non-unique
- `idx_orders_status_date` (order_status, created_at) — non-unique
- `PRIMARY` (id) — unique
- `uq_orders_idempotency` (idempotency_key) — unique
- `uq_orders_number` (order_number) — unique

**Foreign keys**

- `fk_orders_cashier`: `cashier_id` → `users.id` (delete `SET NULL`)
- `fk_orders_customer`: `customer_id` → `users.id` (delete `SET NULL`)

**Checks**

- `chk_orders_amounts`: subtotal >= 0 and tax_amount >= 0 and delivery_fee >= 0 and total_amount >= 0
- `chk_orders_total_balance`: total_amount = subtotal + tax_amount + delivery_fee

### `order_items` — 3 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `order_id` `bigint(20) unsigned` NOT NULL
- `product_id` `bigint(20) unsigned` NOT NULL
- `product_name` `varchar(150)` NOT NULL
- `quantity` `int(10) unsigned` NOT NULL
- `unit_price` `decimal(10,2)` NOT NULL
- `subtotal` `decimal(10,2)` NOT NULL
- `options_json` `longtext` NULL — default `NULL`
- `notes` `varchar(500)` NULL — default `NULL`

**Indexes**

- `idx_order_items_order` (order_id) — non-unique
- `idx_order_items_product` (product_id) — non-unique
- `PRIMARY` (id) — unique

**Foreign keys**

- `fk_order_items_order`: `order_id` → `orders.id` (delete `CASCADE`)
- `fk_order_items_product`: `product_id` → `products.id` (delete `RESTRICT`)

**Checks**

- `chk_order_items_amounts`: quantity > 0 and unit_price >= 0 and subtotal = round(quantity * unit_price,2)
- `options_json`: `json_valid(`options_json`)`

### `order_status_history` — 7 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `order_id` `bigint(20) unsigned` NOT NULL
- `order_number` `varchar(32)` NOT NULL
- `old_status` `varchar(40)` NULL — default `NULL`
- `new_status` `varchar(40)` NOT NULL
- `changed_by` `bigint(20) unsigned` NULL — default `NULL`
- `note` `varchar(500)` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`

**Indexes**

- `fk_order_status_history_user` (changed_by) — non-unique
- `idx_order_status_history_number` (order_number) — non-unique
- `idx_order_status_history_order` (order_id, created_at) — non-unique
- `PRIMARY` (id) — unique

**Foreign keys**

- `fk_order_status_history_order`: `order_id` → `orders.id` (delete `CASCADE`)
- `fk_order_status_history_user`: `changed_by` → `users.id` (delete `SET NULL`)

### `payments` — 3 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `order_id` `bigint(20) unsigned` NOT NULL — UNIQUE
- `payment_method` `varchar(40)` NOT NULL
- `payment_provider` `varchar(40)` NULL — default `NULL`
- `provider_reference` `varchar(190)` NULL — default `NULL`
- `provider_payment_id` `varchar(190)` NULL — default `NULL`
- `provider_event_id` `varchar(190)` NULL — default `NULL`
- `provider_status` `varchar(40)` NULL — default `NULL`
- `gcash_expires_at` `datetime` NULL — default `NULL`
- `metadata_json` `longtext` NULL — default `NULL`
- `amount_paid` `decimal(10,2)` NOT NULL — default `0.00`
- `change_amount` `decimal(10,2)` NOT NULL — default `0.00`
- `payment_status` `enum('pending','paid','failed','refunded')` NOT NULL — default `'pending'`
- `transaction_reference` `varchar(120)` NULL — default `NULL`
- `paid_at` `datetime` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NULL — on update current_timestamp(), default `NULL`

**Indexes**

- `idx_payments_provider_ref` (payment_provider, provider_reference) — non-unique
- `idx_payments_status_date` (payment_status, created_at) — non-unique
- `PRIMARY` (id) — unique
- `uq_payments_order` (order_id) — unique

**Foreign keys**

- `fk_payments_order`: `order_id` → `orders.id` (delete `CASCADE`)

**Checks**

- `chk_payments_amounts`: amount_paid >= 0 and change_amount >= 0 and change_amount <= amount_paid
- `chk_payments_metadata_json`: metadata_json is null or json_valid(metadata_json)

### `products` — 47 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `category_id` `bigint(20) unsigned` NOT NULL
- `product_code` `varchar(80)` NOT NULL — UNIQUE
- `name` `varchar(150)` NOT NULL
- `size` `varchar(40)` NULL — default `NULL`
- `description` `text` NULL — default `NULL`
- `price` `decimal(10,2)` NOT NULL — default `0.00`
- `cost` `decimal(10,2)` NOT NULL — default `0.00`
- `image_path` `longtext` NULL — default `NULL`
- `availability` `tinyint(1)` NOT NULL — default `1`
- `product_status` `enum('active','archived')` NOT NULL — default `'active'`
- `featured` `tinyint(1)` NOT NULL — default `0`
- `best_seller` `tinyint(1)` NOT NULL — default `0`
- `badge` `varchar(40)` NULL — default `NULL`
- `emoji` `varchar(20)` NULL — default `NULL`
- `included_items` `longtext` NULL — default `NULL`
- `options_json` `longtext` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `idx_products_best_seller` (best_seller, featured) — non-unique
- `idx_products_category_state` (category_id, product_status, availability) — non-unique
- `PRIMARY` (id) — unique
- `uq_products_code` (product_code) — unique

**Foreign keys**

- `fk_products_category`: `category_id` → `categories.id` (delete `RESTRICT`)

**Checks**

- `chk_products_included_items_json`: included_items is null or json_valid(included_items)
- `chk_products_price`: price >= 0 and cost >= 0
- `options_json`: `json_valid(`options_json`)`

### `promotions` — 0 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `title` `varchar(150)` NOT NULL
- `description` `text` NULL — default `NULL`
- `discount_type` `enum('percent','amount','bundle','message')` NOT NULL — default `'message'`
- `discount_value` `decimal(10,2)` NOT NULL — default `0.00`
- `image_url` `varchar(1000)` NULL — default `NULL`
- `starts_at` `datetime` NULL — default `NULL`
- `ends_at` `datetime` NULL — default `NULL`
- `is_active` `tinyint(1)` NOT NULL — default `1`
- `created_by` `bigint(20) unsigned` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `fk_promotions_creator` (created_by) — non-unique
- `idx_promotions_active_dates` (is_active, starts_at, ends_at) — non-unique
- `PRIMARY` (id) — unique

**Foreign keys**

- `fk_promotions_creator`: `created_by` → `users.id` (delete `SET NULL`)

### `stock_in` — 5 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `reference` `varchar(40)` NOT NULL — UNIQUE
- `supplier_id` `bigint(20) unsigned` NULL — default `NULL`
- `received_by` `bigint(20) unsigned` NOT NULL
- `received_at` `datetime` NOT NULL
- `notes` `varchar(1000)` NULL — default `NULL`
- `total_cost` `decimal(12,2)` NOT NULL — default `0.00`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`

**Indexes**

- `idx_stock_in_received_by` (received_by) — non-unique
- `idx_stock_in_supplier_date` (supplier_id, received_at) — non-unique
- `PRIMARY` (id) — unique
- `uq_stock_in_reference` (reference) — unique

**Foreign keys**

- `fk_stock_in_receiver`: `received_by` → `users.id` (delete `RESTRICT`)
- `fk_stock_in_supplier`: `supplier_id` → `suppliers.id` (delete `SET NULL`)

### `stock_in_items` — 5 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `stock_in_id` `bigint(20) unsigned` NOT NULL
- `product_id` `bigint(20) unsigned` NOT NULL
- `quantity` `int(10) unsigned` NOT NULL
- `cost_per_unit` `decimal(10,2)` NOT NULL — default `0.00`
- `line_total` `decimal(12,2)` NOT NULL

**Indexes**

- `idx_stock_in_items_product` (product_id) — non-unique
- `PRIMARY` (id) — unique
- `uq_stock_in_item` (stock_in_id, product_id) — unique

**Foreign keys**

- `fk_stock_in_items_parent`: `stock_in_id` → `stock_in.id` (delete `CASCADE`)
- `fk_stock_in_items_product`: `product_id` → `products.id` (delete `RESTRICT`)

**Checks**

- `chk_stock_in_items_amounts`: quantity > 0 and cost_per_unit >= 0 and line_total = round(quantity * cost_per_unit,2)

### `suppliers` — 1 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `name` `varchar(150)` NOT NULL
- `contact_person` `varchar(120)` NULL — default `NULL`
- `phone` `varchar(40)` NULL — default `NULL`
- `email` `varchar(190)` NULL — UNIQUE, default `NULL`
- `address` `varchar(500)` NULL — default `NULL`
- `status` `enum('active','inactive')` NOT NULL — default `'active'`
- `created_by` `bigint(20) unsigned` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `fk_suppliers_creator` (created_by) — non-unique
- `idx_suppliers_status_name` (status, name) — non-unique
- `PRIMARY` (id) — unique
- `uq_suppliers_email` (email) — unique

**Foreign keys**

- `fk_suppliers_creator`: `created_by` → `users.id` (delete `SET NULL`)

### `system_settings` — 2 rows

**Columns**

- `setting_key` `varchar(100)` NOT NULL — PRIMARY KEY
- `setting_value` `longtext` NOT NULL
- `updated_by` `bigint(20) unsigned` NULL — default `NULL`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `fk_system_settings_user` (updated_by) — non-unique
- `PRIMARY` (setting_key) — unique

**Foreign keys**

- `fk_system_settings_user`: `updated_by` → `users.id` (delete `SET NULL`)

**Checks**

- `setting_value`: `json_valid(`setting_value`)`

### `users` — 3 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `full_name` `varchar(120)` NOT NULL
- `username` `varchar(60)` NULL — UNIQUE, default `NULL`
- `email` `varchar(190)` NOT NULL — UNIQUE
- `password_hash` `varchar(255)` NOT NULL
- `phone` `varchar(40)` NULL — default `NULL`
- `avatar` `varchar(500)` NULL — default `NULL`
- `oauth_provider` `varchar(20)` NULL — default `NULL`
- `oauth_subject` `varchar(255)` NULL — default `NULL`
- `email_verified` `tinyint(1)` NOT NULL — default `0`
- `address` `varchar(500)` NULL — default `NULL`
- `role` `enum('admin','cashier','customer')` NOT NULL
- `account_status` `enum('active','inactive','suspended')` NOT NULL — default `'active'`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`
- `last_login_at` `datetime` NULL — default `NULL`

**Indexes**

- `idx_users_role_status` (role, account_status) — non-unique
- `PRIMARY` (id) — unique
- `uq_users_email` (email) — unique
- `uq_users_oauth` (oauth_provider, oauth_subject) — unique
- `uq_users_username` (username) — unique

### `user_preferences` — 2 rows

**Columns**

- `user_id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY
- `theme_id` `varchar(40)` NOT NULL — default `'espresso-gold'`
- `preferences_json` `longtext` NULL — default `NULL`
- `updated_at` `timestamp` NOT NULL — on update current_timestamp(), default `current_timestamp()`

**Indexes**

- `PRIMARY` (user_id) — unique

**Foreign keys**

- `fk_user_preferences_user`: `user_id` → `users.id` (delete `CASCADE`)

**Checks**

- `preferences_json`: `json_valid(`preferences_json`)`

### `website_analytics_events` — 210 rows

**Columns**

- `id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY, auto_increment
- `visitor_id` `char(36)` NOT NULL
- `customer_id` `bigint(20) unsigned` NULL — default `NULL`
- `session_id` `varchar(128)` NULL — default `NULL`
- `event_key` `char(36)` NOT NULL — UNIQUE
- `event_type` `enum('website_visit','product_view','product_interest','add_to_cart','customer_login','order_completed')` NOT NULL
- `product_id` `bigint(20) unsigned` NULL — default `NULL`
- `order_id` `bigint(20) unsigned` NULL — default `NULL`
- `page_url` `varchar(500)` NULL — default `NULL`
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`

**Indexes**

- `idx_analytics_customer_date` (customer_id, created_at) — non-unique
- `idx_analytics_product_type_date` (product_id, event_type, created_at) — non-unique
- `idx_analytics_type_date` (event_type, created_at) — non-unique
- `idx_analytics_visitor_date` (visitor_id, created_at) — non-unique
- `PRIMARY` (id) — unique
- `uq_analytics_event_key` (event_key) — unique
- `uq_analytics_order_event` (order_id, event_type) — unique

**Foreign keys**

- `fk_analytics_customer`: `customer_id` → `users.id` (delete `SET NULL`)
- `fk_analytics_order`: `order_id` → `orders.id` (delete `SET NULL`)
- `fk_analytics_product`: `product_id` → `products.id` (delete `SET NULL`)

### `website_analytics_order_attribution` — 1 rows

**Columns**

- `order_id` `bigint(20) unsigned` NOT NULL — PRIMARY KEY
- `visitor_id` `char(36)` NOT NULL
- `created_at` `timestamp` NOT NULL — default `current_timestamp()`

**Indexes**

- `idx_analytics_order_visitor` (visitor_id) — non-unique
- `PRIMARY` (order_id) — unique

**Foreign keys**

- `fk_analytics_attribution_order`: `order_id` → `orders.id` (delete `CASCADE`)

