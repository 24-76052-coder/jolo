<?php
declare(strict_types=1);

/** CSRF token lifecycle and write-request enforcement. */
function csrf_token(): string
{
    if (empty($_SESSION['csrf_token'])) $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    return (string)$_SESSION['csrf_token'];
}

function require_csrf(): void
{
    $provided = (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($provided === '' || !hash_equals(csrf_token(), $provided)) {
        fail(419, 'Your session token expired. Refresh the page and try again.');
    }
}

/** Every mutating API request must present a valid CSRF token. */
function require_write(): void
{
    require_csrf();
}
