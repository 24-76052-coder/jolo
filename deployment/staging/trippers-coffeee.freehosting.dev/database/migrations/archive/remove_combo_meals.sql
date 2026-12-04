-- Retire the Combo Meals category without deleting product history.
-- Its two products are archived legacy items that still have stock movements,
-- so they are reassigned to FRAPPE and stay archived instead of being deleted.
-- Backup first: database/backups/trippers_coffee_db_before_ui_cleanup_20261127.sql

UPDATE products p
JOIN categories c ON c.id = p.category_id AND c.name = 'Combo Meals'
SET p.category_id = (SELECT id FROM categories WHERE name = 'FRAPPE' LIMIT 1);

DELETE FROM categories WHERE name = 'Combo Meals';

SELECT COUNT(*) AS combo_categories_left FROM categories WHERE name = 'Combo Meals';
SELECT p.id, p.product_code, p.product_status, c.name AS category
FROM products p JOIN categories c ON c.id = p.category_id
WHERE p.product_code IN ('java-chip-frappe', 'cookies-cream-frappe');
