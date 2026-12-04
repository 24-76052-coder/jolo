<?php
declare(strict_types=1);

require_once __DIR__ . '/backend/includes/bootstrap.php';

/** Send visitors to customer sign-in from the site root. */
header('Location: ' . app_url('auth/customer-login.html'), true, 302);
exit;
