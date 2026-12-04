-- Run once against trippers_coffee_db to enable first-party reports tracking.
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
  PRIMARY KEY (id),
  UNIQUE KEY uq_analytics_event_key (event_key),
  KEY idx_analytics_type_date (event_type, created_at),
  KEY idx_analytics_visitor_date (visitor_id, created_at),
  KEY idx_analytics_customer_date (customer_id, created_at),
  KEY idx_analytics_product_type_date (product_id, event_type, created_at),
  UNIQUE KEY uq_analytics_order_event (order_id, event_type),
  CONSTRAINT fk_analytics_customer FOREIGN KEY (customer_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_analytics_product FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_analytics_order FOREIGN KEY (order_id) REFERENCES orders(id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

-- Online order attribution is stored in orders.visitor_id.
