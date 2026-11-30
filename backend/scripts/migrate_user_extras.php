<?php
declare(strict_types=1);

/** CLI-only migration for the staff avatar field. */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit("Not found.\n");
}

$config = require __DIR__ . '/../config/database.php';
$dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $config['host'], $config['port'], $config['name'], $config['charset']);
$pdo = new PDO($dsn, $config['user'], $config['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

$stmt = $pdo->prepare('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
$stmt->execute([$config['name'], 'users', 'avatar']);
if ($stmt->fetchColumn()) {
    fwrite(STDOUT, "The users.avatar column is already present.\n");
    exit(0);
}
$pdo->exec('ALTER TABLE users ADD COLUMN avatar VARCHAR(40) NULL AFTER phone');
fwrite(STDOUT, "Added users.avatar column.\n");
