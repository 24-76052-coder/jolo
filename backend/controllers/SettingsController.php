<?php
declare(strict_types=1);

/**
 * Store settings and per-user appearance and notification preferences.
 *
 * Store-wide values live in system_settings and are admin-only. Personal
 * preferences live on the signed-in user's row, so they never overwrite the
 * store defaults and each account keeps its own choice.
 */
final class SettingsController
{
    /** The nine appearance presets accepted by the shared theme engine. */
    private const THEMES = [
        'espresso-gold',
        'copper-brew',
        'mocha-cream',
        'vanilla-cream',
        'forest-mocha',
        'cinnamon-roast',
        'midnight-coffee',
        'hazelnut-brown',
        'caramel-latte',
    ];

    private const NOTIFICATIONS = ['newOrder', 'lowStock', 'inventory', 'system'];

    public static function get(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        respond(['settings' => SettingsModel::store($pdo)]);
    }

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);

        $settings = array_merge(
            SettingsModel::store($pdo),
            array_intersect_key($input, array_flip([
                'storeName', 'supportEmail', 'phone', 'address',
                'deliveryFee', 'taxRate', 'maintenanceMode',
            ]))
        );

        $settings['storeName'] = mb_substr(trim((string)$settings['storeName']), 0, 80);
        $settings['supportEmail'] = strtolower(trim((string)$settings['supportEmail']));
        $settings['phone'] = mb_substr(trim((string)$settings['phone']), 0, 40);
        $settings['address'] = mb_substr(trim((string)$settings['address']), 0, 500);
        $settings['deliveryFee'] = round(max(0, (float)$settings['deliveryFee']), 2);
        $settings['taxRate'] = max(0, min(1, (float)$settings['taxRate']));
        $settings['maintenanceMode'] = (bool)$settings['maintenanceMode'];

        if (mb_strlen($settings['storeName']) < 2) {
            fail(422, 'Enter a store name with at least 2 characters.');
        }
        if (!valid_email($settings['supportEmail'])) {
            fail(422, 'Enter a valid support email address.');
        }

        $pdo->prepare(
            "INSERT INTO system_settings(setting_key,setting_value,updated_by)
             VALUES('store',?,?)
             ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)"
        )->execute([json_encode($settings, JSON_UNESCAPED_UNICODE), $user['id']]);

        audit($user, 'settings.update', 'store', 'Store settings updated');
        respond(['settings' => $settings]);
    }

    public static function getPreferences(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user = current_user();
        $preferences = $user ? self::readPreferences($pdo, (int)$user['id']) : [];

        respond([
            'themeId' => $user ? self::readTheme($pdo, (int)$user['id']) : 'espresso-gold',
            'mode' => (string)($preferences['mode'] ?? ''),
            'notifications' => self::notificationPreferences($preferences),
            'authenticated' => (bool)$user,
        ]);
    }

    public static function updatePreferences(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin', 'cashier']);

        $preferences = self::readPreferences($pdo, (int)$user['id']);
        unset($preferences['preset']);

        $theme = self::readTheme($pdo, (int)$user['id']);
        if (array_key_exists('themeId', $input)) {
            $candidate = (string)$input['themeId'];
            if (!in_array($candidate, self::THEMES, true)) {
                fail(422, 'Choose one of the nine available themes.');
            }
            $theme = $candidate;
        }

        if (array_key_exists('mode', $input)) {
            $mode = (string)$input['mode'];
            if ($mode !== '' && !in_array($mode, ['light', 'dark'], true)) {
                fail(422, 'Choose a light or dark mode.');
            }
            if ($mode !== '') {
                $preferences['mode'] = $mode;
            }
        }

        if (array_key_exists('notifications', $input)) {
            if (!is_array($input['notifications'])) {
                fail(422, 'Notification preferences must be a list of switches.');
            }
            $notifications = self::notificationPreferences($preferences);
            foreach (self::NOTIFICATIONS as $key) {
                if (!array_key_exists($key, $input['notifications'])) {
                    continue;
                }
                $value = filter_var($input['notifications'][$key], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
                if ($value === null) {
                    fail(422, 'Notification preferences must be on or off.');
                }
                $notifications[$key] = $value;
            }
            $preferences['notifications'] = $notifications;
        }

        self::savePreferences($pdo, (int)$user['id'], $theme, $preferences);

        audit($user, 'preferences.update', (string)$user['id'], 'Appearance and notification preferences updated');

        respond([
            'themeId' => $theme,
            'mode' => (string)($preferences['mode'] ?? ''),
            'notifications' => self::notificationPreferences($preferences),
        ]);
    }

    /** Merge saved switches with the defaults so new options appear enabled. */
    private static function notificationPreferences(array $preferences): array
    {
        $saved = is_array($preferences['notifications'] ?? null) ? $preferences['notifications'] : [];
        $notifications = [];
        foreach (self::NOTIFICATIONS as $key) {
            $notifications[$key] = array_key_exists($key, $saved) ? (bool)$saved[$key] : true;
        }
        return $notifications;
    }

    /** Support both the normalized user_preferences schema and the older
     * users.theme_id/preferences_json layout without migrating or duplicating
     * preference data. */
    private static function hasPreferenceTable(PDO $pdo): bool
    {
        $stmt = $pdo->prepare('SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=? LIMIT 1');
        $stmt->execute(['user_preferences']);
        return (bool)$stmt->fetchColumn();
    }

    private static function readTheme(PDO $pdo, int $userId): string
    {
        $table = self::hasPreferenceTable($pdo) ? 'user_preferences' : 'users';
        $column = $table === 'user_preferences' ? 'theme_id' : 'theme_id';
        $key = $table === 'user_preferences' ? 'user_id' : 'id';
        $stmt = $pdo->prepare("SELECT {$column} FROM {$table} WHERE {$key}=?");
        $stmt->execute([$userId]);
        $theme = $stmt->fetchColumn();
        return is_string($theme) && $theme !== '' ? $theme : 'espresso-gold';
    }

    private static function readPreferences(PDO $pdo, int $userId): array
    {
        $table = self::hasPreferenceTable($pdo) ? 'user_preferences' : 'users';
        $key = $table === 'user_preferences' ? 'user_id' : 'id';
        $stmt = $pdo->prepare("SELECT preferences_json FROM {$table} WHERE {$key}=?");
        $stmt->execute([$userId]);
        $raw = $stmt->fetchColumn();
        $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        return is_array($decoded) ? $decoded : [];
    }

    private static function savePreferences(PDO $pdo, int $userId, string $theme, array $preferences): void
    {
        $json = json_encode($preferences, JSON_UNESCAPED_UNICODE);
        if (self::hasPreferenceTable($pdo)) {
            $pdo->prepare('INSERT INTO user_preferences(user_id,theme_id,preferences_json) VALUES(?,?,?) ON DUPLICATE KEY UPDATE theme_id=VALUES(theme_id),preferences_json=VALUES(preferences_json)')
                ->execute([$userId, $theme, $json]);
            return;
        }
        $pdo->prepare('UPDATE users SET theme_id=?,preferences_json=? WHERE id=?')->execute([$theme, $json, $userId]);
    }
}
