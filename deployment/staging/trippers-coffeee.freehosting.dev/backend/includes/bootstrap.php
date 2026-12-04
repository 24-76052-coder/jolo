<?php
declare(strict_types=1);

/**
 * Single application bootstrap. Loads configuration, shared helpers,
 * middleware, and the one PDO connection used by every module.
 */
// Load local environment values before database configuration.
require_once __DIR__ . '/../config/env.php';

require_once __DIR__ . '/../config/app.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../config/paths.php';
require_once __DIR__ . '/../helpers/Response.php';
require_once __DIR__ . '/../helpers/App.php';
require_once __DIR__ . '/../validation/Rules.php';
require_once __DIR__ . '/../models/Database.php';
require_once __DIR__ . '/../middleware/Session.php';
require_once __DIR__ . '/../middleware/Csrf.php';
require_once __DIR__ . '/../middleware/Auth.php';

// Load the split model/service layers. Database.php is included above and
// require_once keeps the single PDO factory definition unique.
foreach (glob(__DIR__ . '/../models/*.php') ?: [] as $file) require_once $file;
foreach (glob(__DIR__ . '/../services/*.php') ?: [] as $file) require_once $file;
