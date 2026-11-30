<?php
declare(strict_types=1);

/** Compatibility entry point: /staff/dashboard.php serves the POS module. */
$_GET['page'] = 'pos';
require __DIR__ . '/_guard.php';
