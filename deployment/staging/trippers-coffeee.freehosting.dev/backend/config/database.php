<?php
declare(strict_types=1);

/**
 * PDO connection settings. Values come from the environment or built-in XAMPP defaults.
 */

return [
    'host' => trippers_env('TRIPPERS_DB_HOST') ?: '127.0.0.1',
    'port' => (int)(trippers_env('TRIPPERS_DB_PORT') ?: 3306),
    'name' => trippers_env('TRIPPERS_DB_NAME') ?: 'trippers_coffee_db',
    'user' => trippers_env('TRIPPERS_DB_USER') ?: 'root',
    'password' => trippers_env('TRIPPERS_DB_PASSWORD') ?? '',
    'charset' => 'utf8mb4',
];
