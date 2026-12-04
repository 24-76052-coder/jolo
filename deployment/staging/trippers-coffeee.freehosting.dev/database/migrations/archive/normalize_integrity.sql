-- Trippers Coffee database integrity cleanup.
-- Reviewed on MariaDB 10.4.32. Safe to rerun; does not drop columns/tables or delete rows.

-- Add JSON validation for legacy LONGTEXT JSON columns after validating existing rows.
SET @has_products_included_items_check = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='products'
    AND CONSTRAINT_NAME='chk_products_included_items_json' AND CONSTRAINT_TYPE='CHECK'
);
SET @ddl = IF(@has_products_included_items_check=0,
  'ALTER TABLE products ADD CONSTRAINT chk_products_included_items_json CHECK (included_items IS NULL OR JSON_VALID(included_items))',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_payment_metadata_check = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='payments'
    AND CONSTRAINT_NAME='chk_payments_metadata_json' AND CONSTRAINT_TYPE='CHECK'
);
SET @ddl = IF(@has_payment_metadata_check=0,
  'ALTER TABLE payments ADD CONSTRAINT chk_payments_metadata_json CHECK (metadata_json IS NULL OR JSON_VALID(metadata_json))',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

-- Enforce the verified row-level amount and stock movement invariants.
SET @has_order_total_check = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='orders'
    AND CONSTRAINT_NAME='chk_orders_total_balance' AND CONSTRAINT_TYPE='CHECK'
);
SET @ddl = IF(@has_order_total_check=0,
  'ALTER TABLE orders ADD CONSTRAINT chk_orders_total_balance CHECK (total_amount = subtotal + tax_amount + delivery_fee)',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_order_item_amounts_check = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='order_items'
    AND CONSTRAINT_NAME='chk_order_items_amounts' AND CONSTRAINT_TYPE='CHECK'
);
SET @ddl = IF(@has_order_item_amounts_check=0,
  'ALTER TABLE order_items ADD CONSTRAINT chk_order_items_amounts CHECK (quantity > 0 AND unit_price >= 0 AND subtotal = ROUND(quantity * unit_price, 2))',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_stockin_item_amounts_check = IF(
  (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='stock_in_items')=0,
  1,
  (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='stock_in_items'
      AND CONSTRAINT_NAME='chk_stock_in_items_amounts' AND CONSTRAINT_TYPE='CHECK')
);
SET @ddl = IF(@has_stockin_item_amounts_check=0,
  'ALTER TABLE stock_in_items ADD CONSTRAINT chk_stock_in_items_amounts CHECK (quantity > 0 AND cost_per_unit >= 0 AND line_total = ROUND(quantity * cost_per_unit, 2))',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_payment_amounts_check = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='payments'
    AND CONSTRAINT_NAME='chk_payments_amounts' AND CONSTRAINT_TYPE='CHECK'
);
SET @ddl = IF(@has_payment_amounts_check=0,
  'ALTER TABLE payments ADD CONSTRAINT chk_payments_amounts CHECK (amount_paid >= 0 AND change_amount >= 0 AND change_amount <= amount_paid)',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_inventory_delta_check = (
  SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='inventory_transactions'
    AND CONSTRAINT_NAME='chk_inventory_tx_delta' AND CONSTRAINT_TYPE='CHECK'
);
SET @ddl = IF(@has_inventory_delta_check=0,
  'ALTER TABLE inventory_transactions ADD CONSTRAINT chk_inventory_tx_delta CHECK (quantity_change = CAST(new_stock AS SIGNED) - CAST(previous_stock AS SIGNED))',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

-- Mutable records gain an update timestamp; existing rows start NULL so the
-- migration does not claim they were edited at migration time.
SET @has_categories_updated_at = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='categories' AND COLUMN_NAME='updated_at'
);
SET @ddl = IF(@has_categories_updated_at=0,
  'ALTER TABLE categories ADD COLUMN updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP AFTER created_at',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_attendance_updated_at = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attendance' AND COLUMN_NAME='updated_at'
);
SET @ddl = IF(@has_attendance_updated_at=0,
  'ALTER TABLE attendance ADD COLUMN updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP AFTER created_at',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

SET @has_payments_updated_at = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='payments' AND COLUMN_NAME='updated_at'
);
SET @ddl = IF(@has_payments_updated_at=0,
  'ALTER TABLE payments ADD COLUMN updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP AFTER created_at',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;

-- uq_analytics_order_event starts with order_id and covers the order foreign key.
-- Drop only the duplicate non-unique index when its exact shape has been verified.
SET @redundant_index_parts = (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='website_analytics_events'
    AND INDEX_NAME='idx_analytics_order_event'
);
SET @redundant_index_columns = COALESCE((
  SELECT GROUP_CONCAT(CONCAT(SEQ_IN_INDEX,':',COLUMN_NAME) ORDER BY SEQ_IN_INDEX SEPARATOR ',')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='website_analytics_events'
    AND INDEX_NAME='idx_analytics_order_event'
), '');
SET @redundant_index_non_unique = COALESCE((
  SELECT MAX(NON_UNIQUE) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='website_analytics_events'
    AND INDEX_NAME='idx_analytics_order_event'
), 0);
SET @unique_index_columns = COALESCE((
  SELECT GROUP_CONCAT(CONCAT(SEQ_IN_INDEX,':',COLUMN_NAME) ORDER BY SEQ_IN_INDEX SEPARATOR ',')
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='website_analytics_events'
    AND INDEX_NAME='uq_analytics_order_event'
), '');
SET @unique_index_non_unique = COALESCE((
  SELECT MAX(NON_UNIQUE) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='website_analytics_events'
    AND INDEX_NAME='uq_analytics_order_event'
), 1);
SET @ddl = IF(@redundant_index_parts=2
    AND @redundant_index_columns='1:order_id,2:event_type'
    AND @redundant_index_non_unique=1
    AND @unique_index_columns='1:order_id,2:event_type'
    AND @unique_index_non_unique=0,
  'ALTER TABLE website_analytics_events DROP INDEX idx_analytics_order_event',
  'DO 0'
);
PREPARE trippers_stmt FROM @ddl;
EXECUTE trippers_stmt;
DEALLOCATE PREPARE trippers_stmt;
