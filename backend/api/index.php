<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/bootstrap.php';

// Controllers are thin modules loaded only by the front controller.
foreach (glob(__DIR__ . '/../controllers/*.php') ?: [] as $file) require_once $file;

try {
    $pdo = db();
} catch (Throwable $error) {
    error_log('Trippers database connection failed: ' . $error->getMessage());
    json_response(500, ['error' => 'The database is unavailable. Please try again shortly.']);
}

$base = project_base_path();
$uri = rawurldecode((string)(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/'));
if ($base !== '' && str_starts_with($uri, $base)) $uri = substr($uri, strlen($base));
$path = '/' . trim($uri, '/');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$input = in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true) ? json_body() : [];
$routes = require __DIR__ . '/routes.php';

// A missing action file or controller method is a deployment defect, not a
// client error. Fail loudly instead of letting require() become a 400.
foreach ($routes as $route) {
    if (!is_file($route['file']) || !class_exists($route['controller']) || !method_exists($route['controller'], $route['method'])) {
        error_log('Trippers misconfigured route: ' . ($route['pattern'] ?? 'unknown'));
        fail(500, 'A server route is misconfigured. Check the deployment files.');
    }
}

try {
    foreach ($routes as $route) {
        if (!in_array($method, $route['methods'], true)) continue;

        $pattern = $route['pattern'];
        $match = [];
        $matched = str_starts_with($pattern, '#') || str_starts_with($pattern, '~')
            ? preg_match($pattern, $path, $match) === 1
            : $path === $pattern;

        if (!$matched) continue;

        $ctx = [
            'pdo' => $pdo,
            'path' => $path,
            'method' => $method,
            'input' => $input,
            'match' => $match,
        ];
        require $route['file'];
        exit;
    }
    fail(404, 'API endpoint not found.');
} catch (PDOException $error) {
    error_log('Trippers DB error [' . $path . ']: ' . $error->getMessage());
    fail(500, 'The database request could not be completed. Check the database connection and schema.');
} catch (Throwable $error) {
    error_log('Trippers API error: ' . $error->getMessage());
    fail(500, 'The request could not be completed. Please try again shortly.');
}
