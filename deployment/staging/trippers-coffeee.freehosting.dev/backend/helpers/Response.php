<?php
declare(strict_types=1);

/** JSON response helpers. Every API response carries a fresh CSRF token. */
function json_response(int $status, array $payload): never
{
    // Apache/mod_php rewrites non-standard http_response_code() values (such
    // as 419) to 500 on the wire. An explicit status line preserves the code
    // that the frontend contract depends on.
    $reasons = [
        200 => 'OK', 201 => 'Created', 400 => 'Bad Request', 401 => 'Unauthorized',
        403 => 'Forbidden', 404 => 'Not Found', 409 => 'Conflict',
        419 => 'CSRF Token Expired', 422 => 'Unprocessable Entity',
        500 => 'Internal Server Error',
    ];
    $protocol = (string)($_SERVER['SERVER_PROTOCOL'] ?? 'HTTP/1.1');
    if (!str_starts_with($protocol, 'HTTP/')) $protocol = 'HTTP/1.1';
    header($protocol . ' ' . $status . ' ' . ($reasons[$status] ?? 'Status'), true, $status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function respond(array $data, int $status = 200): never
{
    $data['csrfToken'] = csrf_token();
    json_response($status, $data);
}

function fail(int $status, string $message): never
{
    json_response($status, ['error' => $message, 'csrfToken' => csrf_token()]);
}

/** Read the request body once so webhooks can verify the exact raw bytes. */
function raw_request_body(): string
{
    static $raw = null;
    if ($raw === null) {
        $value = file_get_contents('php://input');
        $raw = $value === false ? '' : $value;
    }
    return $raw;
}

function json_body(): array
{
    $raw = raw_request_body();
    if ($raw === '') return [];
    $data = json_decode($raw, true);
    if (!is_array($data)) fail(400, 'Request body must be a JSON object.');
    return $data;
}
