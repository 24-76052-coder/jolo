<?php
declare(strict_types=1);

/** CLI-only migration for the extended admin dashboard tables. */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit("Not found.\n");
}

$config = require __DIR__ . '/../config/database.php';
$dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $config['host'], $config['port'], $config['name'], $config['charset']);
$pdo = new PDO($dsn, $config['user'], $config['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

$sqlFile = dirname(__DIR__, 2) . '/database/migrations/admin_modules.sql';
$sql = (string)file_get_contents($sqlFile);
$sql = preg_replace('/--[^\r\n]*/', '', $sql) ?? $sql;

$created = [];
foreach (preg_split('/;\s*(?:\r?\n|$)/', $sql) ?: [] as $statement) {
    $statement = trim($statement);
    if ($statement === '') continue;
    $pdo->exec($statement);
    if (preg_match('/CREATE TABLE IF NOT EXISTS\s+([A-Za-z0-9_]+)/i', $statement, $match)) {
        $created[] = $match[1];
    }
}

$tables = $pdo->query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('suppliers','stock_in') ORDER BY TABLE_NAME")->fetchAll(PDO::FETCH_COLUMN);
fwrite(STDOUT, 'Admin module tables present: ' . implode(', ', $tables) . "\n");
