<?php
declare(strict_types=1);

require_once __DIR__ . '/backend/includes/bootstrap.php';

/** Root compatibility route: the administrator sign-in page lives in auth/. */
header('Location: ' . app_url('auth/login.php') . '?force=1', true, 302);
exit;
