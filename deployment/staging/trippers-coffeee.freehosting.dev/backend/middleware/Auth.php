<?php
declare(strict_types=1);

/** Database-authoritative identity, status, and role checks. */
function current_user(): ?array
{
    $id = filter_var($_SESSION['user_id'] ?? null, FILTER_VALIDATE_INT);
    if (!$id) return null;
    $stmt = db()->prepare("SELECT id, full_name, username, email, phone, avatar, address, role, account_status, must_change_password, created_at, last_login_at FROM users WHERE id = ? LIMIT 1");
    $stmt->execute([$id]);
    $user = $stmt->fetch();
    if (!$user || $user['account_status'] !== 'active' || $user['role'] === 'cashier') {
        // The staff/cashier workspace has been retired. Historical staff rows
        // remain in the database for sales and attendance records, but they can
        // never authenticate again.
        $_SESSION = [];
        return null;
    }
    // The database remains the source of truth even if an old session contains
    // a different name, email, or role.
    $_SESSION['user_id'] = (int)$user['id'];
    $_SESSION['full_name'] = (string)$user['full_name'];
    $_SESSION['email'] = (string)$user['email'];
    $_SESSION['role'] = (string)$user['role'];
    $_SESSION['logged_in'] = true;
    return $user;
}

function require_user(array $roles = []): array
{
    $user = current_user();
    if (!$user) fail(401, 'Sign in to continue.');
    if ($roles && !in_array($user['role'], $roles, true)) fail(403, 'Your account does not have access to this feature.');
    if ($user['role'] === 'admin' && !empty($user['must_change_password'])) {
        fail(403, 'Set a new password before using the administrator workspace.');
    }
    return $user;
}
