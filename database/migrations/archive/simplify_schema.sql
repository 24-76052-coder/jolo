-- Trippers Coffee Phase 1 schema simplification: 21 tables -> 14 tables.
-- Target: MariaDB 10.4. Safe to rerun; adds columns, backfills once, never drops rows.
-- The old tables are dropped separately by simplify_schema_drop.sql AFTER the PHP
-- changes are deployed and the verification queries pass.
-- Backup first: database/backups/trippers_coffee_db_before_simplification_20261127.sql

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------------
-- 1. Add the new columns (MariaDB supports IF NOT EXISTS for ADD COLUMN).
-- ---------------------------------------------------------------------------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS theme_id VARCHAR(40) NOT NULL DEFAULT 'espresso-gold',
  ADD COLUMN IF NOT EXISTS preferences_json LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS cart_json LONGTEXT NULL;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS visitor_id CHAR(36) NULL;

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS entity_type VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS entity_id BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS old_value VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS new_value VARCHAR(40) NULL;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS stock_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_stock_threshold INT UNSIGNED NOT NULL DEFAULT 5;

ALTER TABLE stock_in ADD COLUMN IF NOT EXISTS items_json LONGTEXT NULL;

-- ---------------------------------------------------------------------------
-- 2. Backfill. Every statement is guarded by the existence of its old table,
--    so the migration remains rerunnable after those tables are dropped.
-- ---------------------------------------------------------------------------
SET @source = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_preferences');
SET @ddl = IF(@source=0, 'DO 0',
  'UPDATE users u LEFT JOIN user_preferences p ON p.user_id=u.id
     SET u.theme_id=COALESCE(p.theme_id,u.theme_id), u.preferences_json=p.preferences_json
   WHERE p.user_id IS NOT NULL AND u.preferences_json IS NULL');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @source = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='website_analytics_order_attribution');
SET @ddl = IF(@source=0, 'DO 0',
  'UPDATE orders o JOIN website_analytics_order_attribution a ON a.order_id=o.id
     SET o.visitor_id=a.visitor_id
   WHERE o.visitor_id IS NULL');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @source = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='order_status_history');
SET @ddl = IF(@source=0, 'DO 0',
  'INSERT INTO audit_logs (user_id,action,target,details,created_at,entity_type,entity_id,old_value,new_value)
   SELECT h.changed_by, ''order.status_changed'', o.order_number, COALESCE(h.note,''''), h.created_at,
          ''order'', h.order_id, h.old_status, h.new_status
     FROM order_status_history h JOIN orders o ON o.id=h.order_id
    WHERE NOT EXISTS (SELECT 1 FROM audit_logs a
                       WHERE a.action=''order.status_changed'' AND a.entity_id=h.order_id
                         AND a.old_value<=>h.old_status AND a.new_value=h.new_status
                         AND a.created_at=h.created_at)');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

-- cart_items currently has zero rows; this also works if lines existed.
SET @source = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='customer_carts');
SET @ddl = IF(@source=0, 'DO 0',
  'UPDATE users u
      SET u.cart_json = (
        SELECT CONCAT(''['', COALESCE(GROUP_CONCAT(JSON_OBJECT(
                 ''product_id'', ci.product_id, ''quantity'', ci.quantity,
                 ''options'', CASE WHEN ci.options_json IS NULL THEN NULL ELSE JSON_EXTRACT(ci.options_json,''$'') END,
                 ''variant_hash'', ci.variant_hash, ''notes'', ci.notes)
                 ORDER BY ci.id SEPARATOR '',''), ''''), '']'')
          FROM customer_carts cc JOIN cart_items ci ON ci.cart_id=cc.id
         WHERE cc.customer_id=u.id)
    WHERE u.cart_json IS NULL AND EXISTS (SELECT 1 FROM customer_carts WHERE customer_id=u.id)');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @source = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='inventory');
SET @ddl = IF(@source=0, 'DO 0',
  'UPDATE products p JOIN inventory i ON i.product_id=p.id
      SET p.stock_quantity=i.quantity, p.low_stock_threshold=i.low_stock_threshold
    WHERE p.stock_quantity=0');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @source = (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='stock_in_items');
SET @ddl = IF(@source=0, 'DO 0',
  'UPDATE stock_in s
      SET s.items_json = (
        SELECT CONCAT(''['', COALESCE(GROUP_CONCAT(JSON_OBJECT(
                 ''product_id'', si.product_id, ''quantity'', si.quantity,
                 ''cost_per_unit'', si.cost_per_unit, ''line_total'', si.line_total)
                 ORDER BY si.id SEPARATOR '',''), ''''), '']'')
          FROM stock_in_items si WHERE si.stock_in_id=s.id)
    WHERE s.items_json IS NULL');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

-- ---------------------------------------------------------------------------
-- 3. Integrity constraints and indexes for the new columns (conditional).
-- ---------------------------------------------------------------------------
SET @has_check = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='users' AND CONSTRAINT_NAME='chk_users_preferences_json' AND CONSTRAINT_TYPE='CHECK');
SET @ddl = IF(@has_check=0,
  'ALTER TABLE users ADD CONSTRAINT chk_users_preferences_json CHECK (preferences_json IS NULL OR JSON_VALID(preferences_json))',
  'DO 0');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @has_check = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='users' AND CONSTRAINT_NAME='chk_users_cart_json' AND CONSTRAINT_TYPE='CHECK');
SET @ddl = IF(@has_check=0,
  'ALTER TABLE users ADD CONSTRAINT chk_users_cart_json CHECK (cart_json IS NULL OR JSON_VALID(cart_json))',
  'DO 0');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @has_check = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='stock_in' AND CONSTRAINT_NAME='chk_stock_in_items_json' AND CONSTRAINT_TYPE='CHECK');
SET @ddl = IF(@has_check=0,
  'ALTER TABLE stock_in ADD CONSTRAINT chk_stock_in_items_json CHECK (items_json IS NULL OR JSON_VALID(items_json))',
  'DO 0');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @has_index = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='orders' AND INDEX_NAME='idx_orders_visitor');
SET @ddl = IF(@has_index=0, 'CREATE INDEX idx_orders_visitor ON orders(visitor_id)', 'DO 0');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

SET @has_index = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='audit_logs' AND INDEX_NAME='idx_audit_entity');
SET @ddl = IF(@has_index=0, 'CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at)', 'DO 0');
PREPARE trippers_stmt FROM @ddl; EXECUTE trippers_stmt; DEALLOCATE PREPARE trippers_stmt;

-- ---------------------------------------------------------------------------
-- 4. Verification counts (read-only). Expect zero unexpected NULL/zero values.
-- ---------------------------------------------------------------------------
SELECT
  (SELECT COUNT(*) FROM orders WHERE visitor_id IS NULL) AS orders_without_visitor,
  (SELECT COUNT(*) FROM audit_logs WHERE action='order.status_changed') AS migrated_status_changes,
  (SELECT COUNT(*) FROM products WHERE stock_quantity=0) AS zero_stock_products,
  (SELECT COUNT(*) FROM users WHERE cart_json IS NOT NULL) AS users_with_cart_column;
