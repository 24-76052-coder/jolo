<?php
declare(strict_types=1);

/**
 * Server-side guard for every Admin module page.
 *
 * Public URLs are clean (/admin/products/). The rewrite in .htaccess sends them
 * here with ?page=products. Access is decided from the PHP session and the role
 * re-read from MySQL on every request — never from the request itself.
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
    header('Location: ' . app_url('auth/customer-login.html') . '?next=' . rawurlencode($next), true, 302);
    exit;
}

if ($user['role'] !== 'admin') {
    $target = $user['role'] === 'customer' ? 'website/index.html' : 'auth/customer-login.html?error=forbidden';
    header('Location: ' . app_url($target), true, 302);
    exit;
}

if (!empty($user['must_change_password'])) {
    header('Location: ' . app_url('auth/customer-login.html') . '?setup=1&next=' . rawurlencode((string)($_SERVER['REQUEST_URI'] ?? '/admin/dashboard/')), true, 302);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
readfile($file);
