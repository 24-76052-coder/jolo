-- Adds the records required for financial reporting. Existing records/tables
-- are preserved; this migration is safe to run more than once.
CREATE TABLE IF NOT EXISTS expenses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category ENUM('electricity','rent','water','internet','supplies','maintenance','other') NOT NULL DEFAULT 'other',
  amount DECIMAL(12,2) NOT NULL,
  description VARCHAR(500) NOT NULL,
  expense_date DATE NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_expenses_date_category (expense_date, category),
  KEY idx_expenses_creator (created_by),
  CONSTRAINT fk_expenses_creator FOREIGN KEY (created_by)
    REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT chk_expenses_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
