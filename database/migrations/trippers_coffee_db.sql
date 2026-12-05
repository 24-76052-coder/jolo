CREATE DATABASE IF NOT EXISTS trippers_coffee_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE trippers_coffee_db;

SET NAMES utf8mb4;
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(120) NOT NULL,
  username VARCHAR(60) NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(40) NULL,
  avatar VARCHAR(500) NULL,
  address VARCHAR(500) NULL,
  theme_id VARCHAR(40) NOT NULL DEFAULT 'espresso-gold',
  preferences_json LONGTEXT NULL,
  cart_json LONGTEXT NULL,
  role ENUM('admin','cashier','customer') NOT NULL,
  account_status ENUM('active','inactive','suspended') NOT NULL DEFAULT 'active',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  last_login_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_role_status (role, account_status),
  CONSTRAINT chk_users_preferences_json CHECK (preferences_json IS NULL OR JSON_VALID(preferences_json)),
  CONSTRAINT chk_users_cart_json CHECK (cart_json IS NULL OR JSON_VALID(cart_json))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_password_reset_user_created (user_id, created_at),
  CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  slug VARCHAR(90) NOT NULL,
  description VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_categories_name (name), UNIQUE KEY uq_categories_slug (slug),
  KEY idx_categories_active_order (is_active, sort_order)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL,
  product_code VARCHAR(80) NOT NULL,
  name VARCHAR(150) NOT NULL,
  size VARCHAR(40) NULL,
  description TEXT NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0,
  cost DECIMAL(10,2) NOT NULL DEFAULT 0,
  image_path LONGTEXT NULL,
  availability TINYINT(1) NOT NULL DEFAULT 1,
  product_status ENUM('active','archived') NOT NULL DEFAULT 'active',
  featured TINYINT(1) NOT NULL DEFAULT 0,
  best_seller TINYINT(1) NOT NULL DEFAULT 0,
  badge VARCHAR(40) NULL,
  emoji VARCHAR(20) NULL,
  included_items LONGTEXT NULL,
  options_json JSON NULL,
  stock_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  low_stock_threshold INT UNSIGNED NOT NULL DEFAULT 5,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_products_code (product_code),
  KEY idx_products_category_state (category_id, product_status, availability),
  KEY idx_products_best_seller (best_seller, featured),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_products_price CHECK (price >= 0 AND cost >= 0),
  CONSTRAINT chk_products_included_items_json CHECK (included_items IS NULL OR JSON_VALID(included_items))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_number VARCHAR(32) NOT NULL,
  idempotency_key VARCHAR(80) NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  cashier_id BIGINT UNSIGNED NULL,
  channel ENUM('online','pos') NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_email VARCHAR(190) NULL,
  customer_phone VARCHAR(40) NULL,
  fulfillment ENUM('Pickup','Delivery') NOT NULL DEFAULT 'Pickup',
  delivery_address VARCHAR(500) NULL,
  order_note VARCHAR(1000) NULL,
  subtotal DECIMAL(10,2) NOT NULL,
  tax_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  delivery_fee DECIMAL(10,2) NOT NULL DEFAULT 0,
  total_amount DECIMAL(10,2) NOT NULL,
  order_status ENUM('New','Confirmed','Preparing','Ready for Pickup','Out for Delivery','Delivered','Completed','Cancelled') NOT NULL DEFAULT 'New',
  visitor_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_orders_number (order_number), UNIQUE KEY uq_orders_idempotency (idempotency_key),
  KEY idx_orders_customer_date (customer_id, created_at), KEY idx_orders_status_date (order_status, created_at),
  KEY idx_orders_cashier_date (cashier_id, created_at), KEY idx_orders_channel_date (channel, created_at),
  KEY idx_orders_visitor (visitor_id),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_orders_cashier FOREIGN KEY (cashier_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT chk_orders_amounts CHECK (subtotal >= 0 AND tax_amount >= 0 AND delivery_fee >= 0 AND total_amount >= 0),
  CONSTRAINT chk_orders_total_balance CHECK (total_amount = subtotal + tax_amount + delivery_fee)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  product_name VARCHAR(150) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  subtotal DECIMAL(10,2) NOT NULL,
  options_json JSON NULL,
  notes VARCHAR(500) NULL,
  PRIMARY KEY (id), KEY idx_order_items_order (order_id), KEY idx_order_items_product (product_id),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_order_items_amounts CHECK (quantity > 0 AND unit_price >= 0 AND subtotal = ROUND(quantity * unit_price, 2))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  order_id BIGINT UNSIGNED NULL,
  transaction_type ENUM('restock','adjustment','sale','return','initial') NOT NULL,
  quantity_change INT NOT NULL,
  previous_stock INT UNSIGNED NOT NULL,
  new_stock INT UNSIGNED NOT NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_inventory_tx_product_date (product_id, created_at),
  CONSTRAINT fk_inventory_tx_product FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT fk_inventory_tx_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_inventory_tx_order FOREIGN KEY (order_id) REFERENCES orders(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT chk_inventory_tx_delta CHECK (quantity_change = CAST(new_stock AS SIGNED) - CAST(previous_stock AS SIGNED))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  payment_method VARCHAR(40) NOT NULL,
  payment_provider VARCHAR(40) NULL,
  provider_reference VARCHAR(190) NULL,
  provider_payment_id VARCHAR(190) NULL,
  provider_event_id VARCHAR(190) NULL,
  provider_status VARCHAR(40) NULL,
  gcash_expires_at DATETIME NULL,
  metadata_json LONGTEXT NULL,
  amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0,
  change_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  payment_status ENUM('pending','paid','failed','refunded') NOT NULL DEFAULT 'pending',
  transaction_reference VARCHAR(120) NULL,
  paid_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_payments_order (order_id), KEY idx_payments_status_date (payment_status, created_at), KEY idx_payments_provider_ref (payment_provider, provider_reference),
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT chk_payments_metadata_json CHECK (metadata_json IS NULL OR JSON_VALID(metadata_json)),
  CONSTRAINT chk_payments_amounts CHECK (amount_paid >= 0 AND change_amount >= 0 AND change_amount <= amount_paid)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS promotions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(150) NOT NULL,
  description TEXT NULL,
  discount_type ENUM('percent','amount','bundle','message') NOT NULL DEFAULT 'message',
  discount_value DECIMAL(10,2) NOT NULL DEFAULT 0,
  image_url VARCHAR(1000) NULL,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_promotions_active_dates (is_active, starts_at, ends_at),
  CONSTRAINT fk_promotions_creator FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS attendance (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  cashier_id BIGINT UNSIGNED NOT NULL,
  shift_date DATE NOT NULL,
  time_in DATETIME NULL,
  time_out DATETIME NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'On time',
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_attendance_cashier_day (cashier_id, shift_date),
  KEY idx_attendance_date (shift_date),
  CONSTRAINT fk_attendance_cashier FOREIGN KEY (cashier_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(100) NOT NULL,
  setting_value JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_system_settings_user FOREIGN KEY (updated_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  target VARCHAR(190) NULL,
  details VARCHAR(1000) NULL,
  entity_type VARCHAR(40) NULL,
  entity_id BIGINT UNSIGNED NULL,
  old_value VARCHAR(40) NULL,
  new_value VARCHAR(40) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), KEY idx_audit_created (created_at), KEY idx_audit_user_created (user_id, created_at),
  KEY idx_audit_entity (entity_type, entity_id, created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO categories (name, slug, description, sort_order) VALUES
 ('Coffee','hot-coffee','Hot coffee',2),
 ('Cold Coffee','iced-coffee','Iced coffee',3),
 ('Non-Coffee','non-coffee','Non-coffee drinks',4),
 ('Frappe','frappe','Blended drinks',5),
 ('Breakfast','meals-snacks','Meals and snacks',6),
 ('Bakery','pastries','Pastries and baked goods',7),
 ('Tea','tea','Hot and iced tea',8);

INSERT IGNORE INTO system_settings (setting_key, setting_value) VALUES
 ('store', JSON_OBJECT('storeName','Trippers Coffee','supportEmail','hello@tripperscoffee.com','phone','','address','','deliveryFee',60,'taxRate',0.08,'maintenanceMode',false)),
 ('data_version', JSON_OBJECT('value',1));

-- Starter menu. Safe to re-run: existing product codes are left untouched.
SET @cat_coffee := (SELECT id FROM categories WHERE name='Coffee');
SET @cat_cold := (SELECT id FROM categories WHERE name='Cold Coffee');
SET @cat_frappe := (SELECT id FROM categories WHERE name='Frappe');
SET @cat_tea := (SELECT id FROM categories WHERE name='Tea');
SET @cat_bakery := (SELECT id FROM categories WHERE name='Bakery');
SET @cat_breakfast := (SELECT id FROM categories WHERE name='Breakfast');

INSERT IGNORE INTO products
  (category_id, product_code, name, description, price, cost, image_path, availability, product_status, featured, best_seller, badge, stock_quantity, low_stock_threshold)
VALUES
  (@cat_coffee,'cafe-latte','Cafe Latte','Espresso and steamed milk, pulled fresh all day.',120,48,'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=84',1,'active',1,0,'House favorite',28,8),
  (@cat_coffee,'americano','Americano','Bold espresso lengthened with hot water.',110,35,'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',30,8),
  (@cat_coffee,'spanish-latte','Spanish Latte','Rich espresso blended with sweetened condensed milk for a silky treat.',150,58,'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=900&q=84',1,'active',1,1,'Best Seller',24,8),
  (@cat_coffee,'caramel-macchiato','Caramel Macchiato','Silky milk, espresso and a soft ribbon of caramel.',160,62,'https://images.unsplash.com/photo-1572442388796-11668a67e53d?auto=format&fit=crop&w=900&q=84',1,'active',1,1,'Popular',22,8),
  (@cat_coffee,'mocha-latte','Mocha Latte','Espresso, chocolate and steamed milk.',150,56,'https://images.unsplash.com/photo-1578314675249-a6910f80cc4e?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',6,8),
  (@cat_coffee,'vietnamese','Vietnamese Coffee','Strong coffee with sweet condensed milk.',130,46,'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',16,6),
  (@cat_cold,'iced-caramel-latte','Iced Caramel Latte','Chilled espresso, milk and caramel over ice.',145,54,'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=900&q=84',1,'active',1,1,'Best Seller',18,8),
  (@cat_cold,'cold-brew','Cold Brew','Slow-steeped coffee served cold.',140,42,'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=900&q=84',1,'active',1,0,'Popular',14,6),
  (@cat_cold,'iced-shaken-espresso','Iced Shaken Espresso','Espresso shaken with ice and a touch of sweetness.',135,48,'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',4,6),
  (@cat_frappe,'java-chip-frappe','Java Chip Frappe','Blended coffee, chocolate chips and cream.',175,72,'https://images.unsplash.com/photo-1572442388796-11668a67e53d?auto=format&fit=crop&w=900&q=84',1,'active',1,1,'Best Seller',9,5),
  (@cat_frappe,'caramel-frappe','Caramel Frappe','Blended caramel coffee finished with cream.',175,70,'https://images.unsplash.com/photo-1541167760496-1628856ab772?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',11,5),
  (@cat_frappe,'cookies-cream-frappe','Cookies & Cream Frappe','Blended cookies, cream and coffee.',180,74,'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=84',1,'active',1,0,'New',3,5),
  (@cat_tea,'earl-grey','Earl Grey Tea','Fragrant black tea with bergamot.',95,28,'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',20,6),
  (@cat_tea,'matcha-latte','Matcha Latte','Stone-ground matcha with steamed milk.',155,60,'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=900&q=84',1,'active',1,0,'Popular',12,6),
  (@cat_bakery,'croissant','Butter Croissant','Flaky, buttery and baked every morning.',85,32,'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=900&q=84',1,'active',1,0,'Baked daily',5,8),
  (@cat_bakery,'blueberry-muffin','Blueberry Muffin','Soft muffin packed with blueberries.',95,36,'https://images.unsplash.com/photo-1607936853589-0498c5fe31db?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',14,8),
  (@cat_breakfast,'turkey-sandwich','Turkey Sandwich','Turkey and fresh greens on toasted bread.',185,78,'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',10,5),
  (@cat_breakfast,'eggs-toast','Eggs & Toast','Eggs cooked to order with toasted bread.',165,66,'https://images.unsplash.com/photo-1525351484163-7529414344d8?auto=format&fit=crop&w=900&q=84',1,'active',0,0,'',8,5);

-- Starter stock is set on insert only; existing products keep their counts.

-- Trippers Coffee Admin Dashboard extension migration.
-- Safe to import more than once: every object uses IF NOT EXISTS.
-- Existing data is never modified or removed.

CREATE TABLE IF NOT EXISTS suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  contact_person VARCHAR(120) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(190) NULL,
  address VARCHAR(500) NULL,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_suppliers_email (email),
  KEY idx_suppliers_status_name (status, name),
  CONSTRAINT fk_suppliers_creator FOREIGN KEY (created_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_in (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reference VARCHAR(40) NOT NULL,
  supplier_id BIGINT UNSIGNED NULL,
  received_by BIGINT UNSIGNED NOT NULL,
  received_at DATETIME NOT NULL,
  notes VARCHAR(1000) NULL,
  total_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  items_json LONGTEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_in_reference (reference),
  KEY idx_stock_in_supplier_date (supplier_id, received_at),
  KEY idx_stock_in_received_by (received_by),
  CONSTRAINT fk_stock_in_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_stock_in_receiver FOREIGN KEY (received_by) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT chk_stock_in_items_json CHECK (items_json IS NULL OR JSON_VALID(items_json))
) ENGINE=InnoDB;

-- Receipt lines are stored in stock_in.items_json; status changes are audit_logs
-- rows with entity_type='order'.

-- Reports Center first-party website events and order-to-visitor attribution.
CREATE TABLE IF NOT EXISTS website_analytics_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  visitor_id CHAR(36) NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  session_id VARCHAR(128) NULL,
  event_key CHAR(36) NOT NULL,
  event_type ENUM('website_visit','product_view','product_interest','add_to_cart','customer_login','order_completed') NOT NULL,
  product_id BIGINT UNSIGNED NULL,
  order_id BIGINT UNSIGNED NULL,
  page_url VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id), UNIQUE KEY uq_analytics_event_key (event_key),
  KEY idx_analytics_type_date (event_type, created_at),
  KEY idx_analytics_visitor_date (visitor_id, created_at),
  KEY idx_analytics_customer_date (customer_id, created_at),
  KEY idx_analytics_product_type_date (product_id, event_type, created_at),
  UNIQUE KEY uq_analytics_order_event (order_id, event_type),
  CONSTRAINT fk_analytics_customer FOREIGN KEY (customer_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_analytics_product FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_analytics_order FOREIGN KEY (order_id) REFERENCES orders(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

-- Online order attribution is orders.visitor_id.

