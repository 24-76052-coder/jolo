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

-- Stock-in lines live in stock_in.items_json; order status changes live in
-- audit_logs with entity_type='order' (see simplify_schema.sql).
