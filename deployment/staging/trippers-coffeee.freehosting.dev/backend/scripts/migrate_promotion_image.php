<?php
declare(strict_types=1);

/**
 * CLI helper: add promotions.image_url when upgrading an older database.
 */

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "Run this migration from the command line.\n");
    exit(1);
}

$config = require __DIR__ . '/../config/database.php';
$dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $config['host'], $config['port'], $config['name'], $config['charset']);
$pdo = new PDO($dsn, $config['user'], $config['password'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);

$column = $pdo->query("SHOW COLUMNS FROM promotions LIKE 'image_url'")->fetch();
if ($column) {
    fwrite(STDOUT, "promotions.image_url already exists; no change made.\n");
    exit(0);
}

$pdo->exec('ALTER TABLE promotions ADD COLUMN image_url VARCHAR(1000) NULL AFTER discount_value');
fwrite(STDOUT, "Added nullable promotions.image_url. Existing promotion records were preserved.\n");
