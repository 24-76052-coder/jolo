<?php
declare(strict_types=1);

/**
 * Server-side guard for customer-only website pages (account, checkout,
 * order-success). Guests return to the customer sign-in page after login.
 */
require_once __DIR__ . '/../backend/includes/bootstrap.php';

$page = (string)($_GET['page'] ?? '');
$allowed = ['account', 'checkout', 'order-success'];
if (!in_array($page, $allowed, true)) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><title>Not found</title><p>That page does not exist.</p>';
    exit;
}

$file = __DIR__ . '/' . $page . '.html';
if (!is_file($file)) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><title>Not found</title><p>That page does not exist.</p>';
    exit;
}

$user = current_user();
if (!$user) {
    header('Location: ' . app_url('auth/customer-login.html') . '?next=' . rawurlencode($page . '.html'), true, 302);
    exit;
}

if ($user['role'] !== 'customer') {
    $target = $user['role'] === 'admin' ? 'admin/dashboard/' : 'auth/customer-login.html?error=forbidden';
    header('Location: ' . app_url($target), true, 302);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
readfile($file);
