<?php
declare(strict_types=1);

/**
 * Server-side guard for every Staff module page.
 *
 * The public URLs use /staff/... while the persisted role value remains
 * `cashier` for database compatibility.
 */
require_once __DIR__ . '/../backend/includes/bootstrap.php';

$page = (string)($_GET['page'] ?? '');
if (!preg_match('/^[A-Za-z0-9_-]+$/', $page)) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><title>Not found</title><p>That page does not exist.</p>';
    exit;
}

$file = __DIR__ . '/' . $page . '/index.html';
if (!is_file($file)) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><title>Not found</title><p>That page does not exist.</p>';
    exit;
}

$user = current_user();
if (!$user) {
    $next = rawurldecode((string)($_SERVER['REQUEST_URI'] ?? '/'));
    header('Location: ' . app_url('auth/login.php') . '?next=' . rawurlencode($next), true, 302);
    exit;
}

if ($user['role'] !== 'cashier') {
    $target = $user['role'] === 'admin' ? 'admin/dashboard/' : 'website/index.html';
    header('Location: ' . app_url($target), true, 302);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
readfile($file);
