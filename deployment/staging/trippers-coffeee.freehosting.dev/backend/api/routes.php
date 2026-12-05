<?php
declare(strict_types=1);

/** Front-controller route table. Each route delegates to one thin action file. */
return [
    ['pattern' => '/api/health', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SystemController', 'method' => 'health', 'file' => __DIR__ . '/../actions/system/health.php'],
    ['pattern' => '/api/catalog', 'methods' => array (
  0 => 'GET',
), 'controller' => 'CatalogController', 'method' => 'catalog', 'file' => __DIR__ . '/../actions/products/list.php'],
    ['pattern' => '/api/auth/me', 'methods' => array (
  0 => 'GET',
), 'controller' => 'AuthController', 'method' => 'me', 'file' => __DIR__ . '/../actions/auth/me.php'],
    ['pattern' => '/api/auth/login', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AuthController', 'method' => 'login', 'file' => __DIR__ . '/../actions/auth/login.php'],
    ['pattern' => '/api/auth/password', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'AuthController', 'method' => 'changePassword', 'file' => __DIR__ . '/../actions/auth/change-password.php'],
    ['pattern' => '/api/auth/logout', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AuthController', 'method' => 'logout', 'file' => __DIR__ . '/../actions/auth/logout.php'],
    ['pattern' => '/api/auth/forgot', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AuthController', 'method' => 'forgot', 'file' => __DIR__ . '/../actions/auth/forgot-password.php'],
    ['pattern' => '/api/auth/reset', 'methods' => ['POST'], 'controller' => 'AuthController', 'method' => 'resetPassword', 'file' => __DIR__ . '/../actions/auth/reset-password.php'],
    ['pattern' => '/api/customer/register', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AuthController', 'method' => 'customerRegister', 'file' => __DIR__ . '/../actions/auth/customer-register.php'],
    ['pattern' => '/api/customer/login', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AuthController', 'method' => 'customerLogin', 'file' => __DIR__ . '/../actions/auth/customer-login.php'],
    ['pattern' => '/api/customer/google/start', 'methods' => ['GET'], 'controller' => 'AuthController', 'method' => 'googleStart', 'file' => __DIR__ . '/../actions/auth/google-start.php'],
    ['pattern' => '/api/customer/google/callback', 'methods' => ['GET'], 'controller' => 'AuthController', 'method' => 'googleCallback', 'file' => __DIR__ . '/../actions/auth/google-callback.php'],
    ['pattern' => '/api/customer/logout', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AuthController', 'method' => 'customerLogout', 'file' => __DIR__ . '/../actions/auth/customer-logout.php'],
    ['pattern' => '/api/customer/me', 'methods' => array (
  0 => 'GET',
), 'controller' => 'AuthController', 'method' => 'customerMe', 'file' => __DIR__ . '/../actions/auth/customer-me.php'],
    ['pattern' => '/api/customer/profile', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'AuthController', 'method' => 'customerProfile', 'file' => __DIR__ . '/../actions/customers/profile.php'],
    ['pattern' => '/api/customer/password', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'AuthController', 'method' => 'customerPassword', 'file' => __DIR__ . '/../actions/customers/password.php'],
    ['pattern' => '/api/state', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SystemController', 'method' => 'getState', 'file' => __DIR__ . '/../actions/cart/get.php'],
    ['pattern' => '#^/api/state/([A-Za-z0-9_:-]+)$#', 'methods' => array (
  0 => 'PUT',
  1 => 'PATCH',
), 'controller' => 'SystemController', 'method' => 'putState', 'file' => __DIR__ . '/../actions/cart/save.php'],
    ['pattern' => '/api/cart/buy', 'methods' => array (
  0 => 'POST',
), 'controller' => 'CartController', 'method' => 'buy', 'file' => __DIR__ . '/../actions/cart/buy.php'],
    ['pattern' => '/api/cart/add', 'methods' => array (
  0 => 'POST',
), 'controller' => 'CartController', 'method' => 'add', 'file' => __DIR__ . '/../actions/cart/add.php'],
    ['pattern' => '/api/cart/update', 'methods' => array (
  0 => 'POST',
), 'controller' => 'CartController', 'method' => 'update', 'file' => __DIR__ . '/../actions/cart/update.php'],
    ['pattern' => '/api/cart/remove', 'methods' => array (
  0 => 'POST',
), 'controller' => 'CartController', 'method' => 'remove', 'file' => __DIR__ . '/../actions/cart/remove.php'],
    ['pattern' => '/api/cart/summary', 'methods' => array (
  0 => 'GET',
), 'controller' => 'CartController', 'method' => 'summary', 'file' => __DIR__ . '/../actions/cart/summary.php'],
    ['pattern' => '/api/orders', 'methods' => array (
  0 => 'POST',
), 'controller' => 'OrderController', 'method' => 'create', 'file' => __DIR__ . '/../actions/orders/create.php'],
    ['pattern' => '~^/api/orders/(#[A-Za-z0-9-]+)$~', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'OrderController', 'method' => 'updateStatus', 'file' => __DIR__ . '/../actions/orders/update-status.php'],
    ['pattern' => '/api/attendance', 'methods' => array (
  0 => 'GET',
), 'controller' => 'AttendanceController', 'method' => 'list', 'file' => __DIR__ . '/../actions/attendance/list.php'],
    ['pattern' => '/api/attendance', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AttendanceController', 'method' => 'clock', 'file' => __DIR__ . '/../actions/attendance/clock.php'],
    ['pattern' => '/api/attendance/record', 'methods' => array (
  0 => 'POST',
), 'controller' => 'AttendanceController', 'method' => 'record', 'file' => __DIR__ . '/../actions/attendance/record.php'],
    ['pattern' => '/api/users', 'methods' => array (
  0 => 'GET',
), 'controller' => 'StaffController', 'method' => 'list', 'file' => __DIR__ . '/../actions/staff/list.php'],
    ['pattern' => '/api/users', 'methods' => array (
  0 => 'POST',
), 'controller' => 'StaffController', 'method' => 'create', 'file' => __DIR__ . '/../actions/staff/create.php'],
    ['pattern' => '#^/api/users/(\\d+)$#', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'StaffController', 'method' => 'update', 'file' => __DIR__ . '/../actions/staff/update.php'],
    ['pattern' => '#^/api/users/(\\d+)/permanent$#', 'methods' => ['DELETE'], 'controller' => 'StaffController', 'method' => 'permanentlyDelete', 'file' => __DIR__ . '/../actions/staff/permanent-delete.php'],
    ['pattern' => '#^/api/users/(\\d+)$#', 'methods' => array (
  0 => 'DELETE',
), 'controller' => 'StaffController', 'method' => 'deactivate', 'file' => __DIR__ . '/../actions/staff/delete.php'],
    ['pattern' => '/api/profile', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'ProfileController', 'method' => 'update', 'file' => __DIR__ . '/../actions/profile/update.php'],
    ['pattern' => '/api/profile/avatar', 'methods' => array (
  0 => 'POST',
  1 => 'DELETE',
), 'controller' => 'ProfileController', 'method' => 'avatar', 'file' => __DIR__ . '/../actions/profile/avatar.php'],
    ['pattern' => '/api/settings', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SettingsController', 'method' => 'get', 'file' => __DIR__ . '/../actions/settings/get.php'],
    ['pattern' => '/api/settings', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'SettingsController', 'method' => 'update', 'file' => __DIR__ . '/../actions/settings/update.php'],
    ['pattern' => '/api/promotions', 'methods' => array (
  0 => 'GET',
), 'controller' => 'PromotionController', 'method' => 'list', 'file' => __DIR__ . '/../actions/promotions/list.php'],
    ['pattern' => '/api/promotions', 'methods' => array (
  0 => 'POST',
), 'controller' => 'PromotionController', 'method' => 'create', 'file' => __DIR__ . '/../actions/promotions/create.php'],
    ['pattern' => '#^/api/promotions/(\\d+)$#', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'PromotionController', 'method' => 'update', 'file' => __DIR__ . '/../actions/promotions/update.php'],
    ['pattern' => '#^/api/promotions/(\\d+)$#', 'methods' => array (
  0 => 'DELETE',
), 'controller' => 'PromotionController', 'method' => 'deactivate', 'file' => __DIR__ . '/../actions/promotions/delete.php'],
    ['pattern' => '/api/preferences', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SettingsController', 'method' => 'getPreferences', 'file' => __DIR__ . '/../actions/settings/preferences-get.php'],
    ['pattern' => '/api/preferences', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'SettingsController', 'method' => 'updatePreferences', 'file' => __DIR__ . '/../actions/settings/preferences-update.php'],
    ['pattern' => '/api/audit', 'methods' => array (
  0 => 'GET',
), 'controller' => 'AuditController', 'method' => 'list', 'file' => __DIR__ . '/../actions/audit/list.php'],
    ['pattern' => '/api/system/overview', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SystemController', 'method' => 'overview', 'file' => __DIR__ . '/../actions/system/overview.php'],
    ['pattern' => '/api/system/info', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SystemController', 'method' => 'info', 'file' => __DIR__ . '/../actions/system/info.php'],
    ['pattern' => '/api/dashboard', 'methods' => array (
  0 => 'GET',
), 'controller' => 'DashboardController', 'method' => 'get', 'file' => __DIR__ . '/../actions/dashboard/get.php'],
    ['pattern' => '/api/categories', 'methods' => array (
  0 => 'GET',
), 'controller' => 'CategoryController', 'method' => 'list', 'file' => __DIR__ . '/../actions/categories/list.php'],
    ['pattern' => '/api/categories', 'methods' => array (
  0 => 'POST',
), 'controller' => 'CategoryController', 'method' => 'create', 'file' => __DIR__ . '/../actions/categories/create.php'],
    ['pattern' => '#^/api/categories/(\\d+)$#', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'CategoryController', 'method' => 'update', 'file' => __DIR__ . '/../actions/categories/update.php'],
    ['pattern' => '#^/api/categories/(\\d+)$#', 'methods' => array (
  0 => 'DELETE',
), 'controller' => 'CategoryController', 'method' => 'delete', 'file' => __DIR__ . '/../actions/categories/delete.php'],
    ['pattern' => '/api/inventory/adjust', 'methods' => array (
  0 => 'POST',
), 'controller' => 'InventoryController', 'method' => 'adjust', 'file' => __DIR__ . '/../actions/inventory/adjust.php'],
    ['pattern' => '/api/suppliers', 'methods' => array (
  0 => 'GET',
), 'controller' => 'SupplierController', 'method' => 'list', 'file' => __DIR__ . '/../actions/suppliers/list.php'],
    ['pattern' => '/api/suppliers', 'methods' => array (
  0 => 'POST',
), 'controller' => 'SupplierController', 'method' => 'create', 'file' => __DIR__ . '/../actions/suppliers/create.php'],
    ['pattern' => '#^/api/suppliers/(\\d+)$#', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'SupplierController', 'method' => 'update', 'file' => __DIR__ . '/../actions/suppliers/update.php'],
    ['pattern' => '#^/api/suppliers/(\\d+)$#', 'methods' => array (
  0 => 'DELETE',
), 'controller' => 'SupplierController', 'method' => 'deactivate', 'file' => __DIR__ . '/../actions/suppliers/delete.php'],
    ['pattern' => '/api/stock-in', 'methods' => array (
  0 => 'GET',
), 'controller' => 'StockInController', 'method' => 'list', 'file' => __DIR__ . '/../actions/stock-in/list.php'],
    ['pattern' => '/api/stock-in', 'methods' => array (
  0 => 'POST',
), 'controller' => 'StockInController', 'method' => 'create', 'file' => __DIR__ . '/../actions/stock-in/create.php'],
    ['pattern' => '/api/customers', 'methods' => array (
  0 => 'GET',
), 'controller' => 'CustomerController', 'method' => 'list', 'file' => __DIR__ . '/../actions/customers/list.php'],
    ['pattern' => '#^/api/customers/(\\d+)$#', 'methods' => array (
  0 => 'PATCH',
), 'controller' => 'CustomerController', 'method' => 'updateStatus', 'file' => __DIR__ . '/../actions/customers/update-status.php'],
    ['pattern' => '/api/payments', 'methods' => array (
  0 => 'GET',
), 'controller' => 'PaymentController', 'method' => 'list', 'file' => __DIR__ . '/../actions/payments/list.php'],
    ['pattern' => '/api/payments/config', 'methods' => ['GET'], 'controller' => 'PaymentController', 'method' => 'config', 'file' => __DIR__ . '/../actions/payments/config.php'],
    ['pattern' => '/api/payments/start', 'methods' => ['POST'], 'controller' => 'PaymentController', 'method' => 'start', 'file' => __DIR__ . '/../actions/payments/start.php'],
    ['pattern' => '/api/payments/status', 'methods' => ['GET'], 'controller' => 'PaymentController', 'method' => 'status', 'file' => __DIR__ . '/../actions/payments/status.php'],
    ['pattern' => '/api/payments/gcash/config', 'methods' => array (
  0 => 'GET',
), 'controller' => 'PaymentController', 'method' => 'gcashConfig', 'file' => __DIR__ . '/../actions/payments/gcash-config.php'],
    ['pattern' => '/api/payments/gcash/start', 'methods' => array (
  0 => 'POST',
), 'controller' => 'PaymentController', 'method' => 'startGcash', 'file' => __DIR__ . '/../actions/payments/gcash-start.php'],
    ['pattern' => '/api/payments/gcash/status', 'methods' => array (
  0 => 'GET',
), 'controller' => 'PaymentController', 'method' => 'gcashStatus', 'file' => __DIR__ . '/../actions/payments/gcash-status.php'],
    ['pattern' => '/api/payments/gcash/webhook', 'methods' => array (
  0 => 'POST',
), 'controller' => 'PaymentController', 'method' => 'gcashWebhook', 'file' => __DIR__ . '/../actions/payments/gcash-webhook.php'],
    ['pattern' => '/api/payments/record', 'methods' => ['POST'], 'controller' => 'PaymentController', 'method' => 'record', 'file' => __DIR__ . '/../actions/payments/record.php'],
    ['pattern' => '/api/payments/verify', 'methods' => ['POST'], 'controller' => 'PaymentController', 'method' => 'verify', 'file' => __DIR__ . '/../actions/payments/verify.php'],
    ['pattern' => '/api/payments/refund', 'methods' => ['POST'], 'controller' => 'PaymentController', 'method' => 'refund', 'file' => __DIR__ . '/../actions/payments/refund.php'],
    ['pattern' => '/api/transactions', 'methods' => array (
  0 => 'GET',
), 'controller' => 'TransactionController', 'method' => 'list', 'file' => __DIR__ . '/../actions/transactions/list.php'],
    ['pattern' => '/api/reports', 'methods' => array (
  0 => 'GET',
), 'controller' => 'ReportController', 'method' => 'get', 'file' => __DIR__ . '/../actions/reports/get.php'],
    ['pattern' => '/api/reports/forecast', 'methods' => ['GET'], 'controller' => 'ReportController', 'method' => 'forecast', 'file' => __DIR__ . '/../actions/reports/forecast.php'],
    ['pattern' => '/api/finance/summary', 'methods' => ['GET'], 'controller' => 'FinanceController', 'method' => 'summary', 'file' => __DIR__ . '/../actions/finance/summary.php'],
    ['pattern' => '/api/expenses', 'methods' => ['GET'], 'controller' => 'FinanceController', 'method' => 'expenses', 'file' => __DIR__ . '/../actions/finance/expenses.php'],
    ['pattern' => '/api/expenses', 'methods' => ['POST'], 'controller' => 'FinanceController', 'method' => 'createExpense', 'file' => __DIR__ . '/../actions/finance/expense-create.php'],
    ['pattern' => '#^/api/expenses/(\d+)$#', 'methods' => ['PATCH'], 'controller' => 'FinanceController', 'method' => 'updateExpense', 'file' => __DIR__ . '/../actions/finance/expense-update.php'],
    ['pattern' => '#^/api/expenses/(\d+)$#', 'methods' => ['DELETE'], 'controller' => 'FinanceController', 'method' => 'deleteExpense', 'file' => __DIR__ . '/../actions/finance/expense-delete.php'],
    ['pattern' => '/api/analytics/events', 'methods' => ['POST'], 'controller' => 'ReportController', 'method' => 'track', 'file' => __DIR__ . '/../actions/reports/track.php'],
    ['pattern' => '~^/api/orders/(#[A-Za-z0-9-]+)/history$~', 'methods' => array (
  0 => 'GET',
), 'controller' => 'OrderController', 'method' => 'history', 'file' => __DIR__ . '/../actions/orders/history.php'],
];
