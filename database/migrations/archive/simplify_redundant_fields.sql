-- Run only after taking a verified backup of trippers_coffee_db.
-- The PHP handlers must be deployed with this migration:
--   backend/controllers/SettingsController.php
--   backend/controllers/OrderController.php

-- theme_id is the canonical preset; preferences_json retains other options
-- such as the light/dark mode. Preferences now live on the users row.
UPDATE users
SET preferences_json = JSON_REMOVE(preferences_json, '$.preset')
WHERE preferences_json IS NOT NULL
  AND preferences_json <> ''
  AND JSON_VALID(preferences_json)
  AND JSON_CONTAINS_PATH(preferences_json, 'one', '$.preset');

-- Order status history is now kept in audit_logs with entity_type='order';
-- the redundant order_number snapshot column is no longer created.
