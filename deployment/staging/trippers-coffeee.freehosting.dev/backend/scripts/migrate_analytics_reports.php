<?php
declare(strict_types=1);

/**
 * CLI-only, idempotent migration for the Reports Center analytics tables.
 *
 * Run: php backend/scripts/migrate_analytics_reports.php
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit("Not found.\n");
}

$config = require __DIR__ . '/../config/database.php';
$dsn = sprintf(
    'mysql:host=%s;port=%d;dbname=%s;charset=%s',
    $config['host'],
    $config['port'],
    $config['name'],
    $config['charset']
);
$pdo = new PDO($dsn, $config['user'], $config['password'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
]);

$sqlFile = dirname(__DIR__, 2) . '/database/migrations/analytics_reports.sql';
$sql = (string)file_get_contents($sqlFile);
$sql = preg_replace('/--[^\r\n]*/', '', $sql) ?? $sql;

foreach (preg_split('/;\s*(?:\r?\n|$)/', $sql) ?: [] as $statement) {
    $statement = trim($statement);
    if ($statement !== '') $pdo->exec($statement);
}

$database = (string)$pdo->query('SELECT DATABASE()')->fetchColumn();
$indexExists = static function (string $table, string $index) use ($pdo, $database): bool {
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?'
    );
    $stmt->execute([$database, $table, $index]);
    return (int)$stmt->fetchColumn() > 0;
};

// Never delete analytics records to make the unique constraint fit. If prior
// duplicates exist, preserve them and stop so an administrator can review them.
$duplicateEvents = (int)$pdo->query(
    "SELECT COUNT(*) FROM (
       SELECT 1 FROM website_analytics_events
       WHERE order_id IS NOT NULL
       GROUP BY order_id,event_type HAVING COUNT(*)>1
     ) duplicate_groups"
)->fetchColumn();
if (!$indexExists('website_analytics_events', 'uq_analytics_order_event') && $duplicateEvents > 0) {
    throw new RuntimeException('Duplicate order analytics events exist. No rows were changed; review them before adding uq_analytics_order_event.');
}
if (!$indexExists('website_analytics_events', 'uq_analytics_order_event')) {
    $pdo->exec('ALTER TABLE website_analytics_events ADD UNIQUE KEY uq_analytics_order_event (order_id, event_type)');
}

// The unique index begins with order_id, so it also supports the order foreign
// key. Remove only the redundant non-unique copy after verifying its exact shape.
$redundantIndex = $pdo->prepare(
    'SELECT COUNT(*),GROUP_CONCAT(CONCAT(SEQ_IN_INDEX,":",COLUMN_NAME) ORDER BY SEQ_IN_INDEX SEPARATOR ","),MAX(NON_UNIQUE)
     FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?'
);
$redundantIndex->execute([$database, 'website_analytics_events', 'idx_analytics_order_event']);
[$indexColumns, $indexShape, $nonUnique] = $redundantIndex->fetch(PDO::FETCH_NUM);
$uniqueIndex = $pdo->prepare(
    'SELECT COUNT(*),GROUP_CONCAT(CONCAT(SEQ_IN_INDEX,":",COLUMN_NAME) ORDER BY SEQ_IN_INDEX SEPARATOR ","),MAX(NON_UNIQUE)
     FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?'
);
$uniqueIndex->execute([$database, 'website_analytics_events', 'uq_analytics_order_event']);
[$uniqueColumns, $uniqueShape, $uniqueNonUnique] = $uniqueIndex->fetch(PDO::FETCH_NUM);
if ((int)$indexColumns === 2 && $indexShape === '1:order_id,2:event_type' && (int)$nonUnique === 1
    && (int)$uniqueColumns === 2 && $uniqueShape === '1:order_id,2:event_type' && (int)$uniqueNonUnique === 0) {
    $pdo->exec('ALTER TABLE website_analytics_events DROP INDEX idx_analytics_order_event');
}

$tables = $pdo->query(
    "SELECT TABLE_NAME FROM information_schema.TABLES
     WHERE TABLE_SCHEMA=DATABASE()
       AND TABLE_NAME IN ('website_analytics_events','orders')
     ORDER BY TABLE_NAME"
)->fetchAll(PDO::FETCH_COLUMN);
fwrite(STDOUT, 'Reports tables present: ' . implode(', ', $tables) . "\n");
