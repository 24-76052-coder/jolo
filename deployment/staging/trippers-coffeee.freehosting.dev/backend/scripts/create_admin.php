<?php
declare(strict_types=1);

/**
 * CLI helper: create or repair the bootstrap administrator account.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit("Not found.\n");
}

$config = require __DIR__ . '/../config/database.php';
$name = trim((string)getenv('TRIPPERS_ADMIN_NAME'));
$username = strtolower(trim((string)(getenv('TRIPPERS_ADMIN_USERNAME') ?: 'admin')));
$email = strtolower(trim((string)getenv('TRIPPERS_ADMIN_EMAIL')));
$password = (string)getenv('TRIPPERS_ADMIN_PASSWORD');
if ($name === '' || !preg_match('/^[a-z0-9_.-]{1,60}$/', $username) || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 12) {
    fwrite(STDERR, "Set TRIPPERS_ADMIN_NAME, TRIPPERS_ADMIN_EMAIL, and TRIPPERS_ADMIN_PASSWORD (at least 12 characters). TRIPPERS_ADMIN_USERNAME is optional and defaults to admin.\n");
    exit(2);
}

$dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $config['host'], $config['port'], $config['name'], $config['charset']);
$pdo = new PDO($dsn, $config['user'], $config['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$stmt = $pdo->prepare("INSERT INTO users (full_name,username,email,password_hash,role) VALUES (?,?,?,?,'admin') ON DUPLICATE KEY UPDATE full_name=VALUES(full_name),username=VALUES(username),password_hash=VALUES(password_hash),role='admin',account_status='active'");
$stmt->execute([$name, $username, $email, password_hash($password, PASSWORD_DEFAULT)]);
fwrite(STDOUT, "Administrator account is ready for {$email}.\n");
