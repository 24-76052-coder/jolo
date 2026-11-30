<?php
declare(strict_types=1);

/** CLI-only migration for the product emoji and combo-item fields. */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit("Not found.\n");
}

$config = require __DIR__ . '/../config/database.php';
$dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $config['host'], $config['port'], $config['name'], $config['charset']);
$pdo = new PDO($dsn, $config['user'], $config['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

$existing = [];
$stmt = $pdo->prepare('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?');
$stmt->execute([$config['name'], 'products']);
foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $column) $existing[strtolower($column)] = true;

$added = [];
if (!isset($existing['emoji'])) {
    $pdo->exec('ALTER TABLE products ADD COLUMN emoji VARCHAR(20) NULL AFTER badge');
    $added[] = 'emoji';
}
if (!isset($existing['included_items'])) {
    $pdo->exec('ALTER TABLE products ADD COLUMN included_items LONGTEXT NULL AFTER emoji');
    $added[] = 'included_items';
}
fwrite(STDOUT, $added ? ("Added product columns: " . implode(', ', $added) . "\n") : "Product emoji and combo-item columns are already present.\n");
