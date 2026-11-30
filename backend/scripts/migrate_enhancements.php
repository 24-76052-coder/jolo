<?php
declare(strict_types=1);

/**
 * CLI-only, idempotent migration for user avatars and payment provider references.
 *
 * Run: php backend/scripts/migrate_enhancements.php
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

function column_exists(PDO $pdo, string $database, string $table, string $column): bool
{
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?'
    );
    $stmt->execute([$database, $table, $column]);
    return (int)$stmt->fetchColumn() > 0;
}

function index_exists(PDO $pdo, string $database, string $table, string $index): bool
{
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?'
    );
    $stmt->execute([$database, $table, $index]);
    return (int)$stmt->fetchColumn() > 0;
}

function add_column(PDO $pdo, string $database, string $table, string $column, string $definition): void
{
    if (column_exists($pdo, $database, $table, $column)) {
        fwrite(STDOUT, "Already present: {$table}.{$column}\n");
        return;
    }
    $pdo->exec("ALTER TABLE {$table} ADD COLUMN {$column} {$definition}");
    fwrite(STDOUT, "Added: {$table}.{$column}\n");
}

$db = (string)$config['name'];

$pdo->exec('ALTER TABLE users MODIFY COLUMN avatar VARCHAR(500) NULL AFTER phone');
fwrite(STDOUT, "Ensured: users.avatar VARCHAR(500)\n");

add_column($pdo, $db, 'payments', 'payment_provider', "VARCHAR(40) NULL AFTER payment_method");
add_column($pdo, $db, 'payments', 'provider_reference', "VARCHAR(190) NULL AFTER payment_provider");
add_column($pdo, $db, 'payments', 'provider_payment_id', "VARCHAR(190) NULL AFTER provider_reference");
add_column($pdo, $db, 'payments', 'provider_event_id', "VARCHAR(190) NULL AFTER provider_payment_id");
add_column($pdo, $db, 'payments', 'provider_status', "VARCHAR(40) NULL AFTER provider_event_id");
add_column($pdo, $db, 'payments', 'gcash_expires_at', "DATETIME NULL AFTER provider_status");
add_column($pdo, $db, 'payments', 'metadata_json', "LONGTEXT NULL AFTER gcash_expires_at");

if (!index_exists($pdo, $db, 'payments', 'idx_payments_provider_ref')) {
    $pdo->exec('ALTER TABLE payments ADD KEY idx_payments_provider_ref (payment_provider, provider_reference)');
    fwrite(STDOUT, "Added index: payments.idx_payments_provider_ref\n");
} else {
    fwrite(STDOUT, "Already present index: payments.idx_payments_provider_ref\n");
}

fwrite(STDOUT, "Enhancement migration complete.\n");
