<?php
declare(strict_types=1);

/** Compatibility entry point: /admin/dashboard.php serves the Dashboard module. */
$_GET['page'] = 'dashboard';
require __DIR__ . '/_guard.php';
