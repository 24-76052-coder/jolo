<?php
declare(strict_types=1);

/** Read-only, credential-free runtime details for Admin and Cashier Settings. */
final class SettingsSystemInfoController
{
    public static function get(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin', 'cashier']);

        $store = SettingsModel::store($pdo);
        $connected = false;
        $databaseVersion = '';
        try {
            $pdo->query('SELECT 1');
            $connected = true;
            $databaseVersion = (string)$pdo->query('SELECT VERSION()')->fetchColumn();
        } catch (Throwable $error) {
            error_log('Trippers settings health check failed: ' . $error->getMessage());
        }

        respond([
            'applicationName' => (string)($store['storeName'] ?? 'Trippers Coffee'),
            'applicationVersion' => defined('TRIPPERS_APP_VERSION') ? TRIPPERS_APP_VERSION : '1.0.0',
            'phpVersion' => PHP_VERSION,
            'databaseDriver' => (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME),
            'databaseStatus' => $connected ? 'Connected' : 'Unavailable',
            'databaseVersion' => $databaseVersion,
            'serverTime' => date('c'),
            'timezone' => date_default_timezone_get(),
            'platform' => PHP_OS_FAMILY,
            'memoryLimit' => (string)ini_get('memory_limit'),
            'maintenanceMode' => (bool)($store['maintenanceMode'] ?? false),
            'status' => $connected ? 'healthy' : 'degraded',
        ]);
    }
}
