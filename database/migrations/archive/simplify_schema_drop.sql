-- Run this ONLY after simplify_schema.sql, the PHP changes, and the smoke tests
-- have all succeeded. Restore from database/backups/ if anything looks wrong.
-- Drop order respects foreign keys: cart_items -> customer_carts,
-- stock_in_items -> stock_in (stock_in itself is kept in Phase 1).

DROP TABLE IF EXISTS cart_items;
DROP TABLE IF EXISTS customer_carts;
DROP TABLE IF EXISTS user_preferences;
DROP TABLE IF EXISTS website_analytics_order_attribution;
DROP TABLE IF EXISTS order_status_history;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS stock_in_items;

SELECT COUNT(*) AS remaining_tables FROM information_schema.TABLES
WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE';
