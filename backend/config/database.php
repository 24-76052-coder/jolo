<?php
declare(strict_types=1);

/**
 * PDO connection settings. Values come from the environment or built-in XAMPP defaults.
 */

return [
    'host' => getenv('TRIPPERS_DB_HOST') ?: '127.0.0.1',
    'port' => (int)(getenv('TRIPPERS_DB_PORT') ?: 3306),
    'name' => getenv('TRIPPERS_DB_NAME') ?: 'trippers_coffee_db',
    'user' => getenv('TRIPPERS_DB_USER') ?: 'root',
    'password' => getenv('TRIPPERS_DB_PASSWORD') !== false ? getenv('TRIPPERS_DB_PASSWORD') : '',
    'charset' => 'utf8mb4',
];
