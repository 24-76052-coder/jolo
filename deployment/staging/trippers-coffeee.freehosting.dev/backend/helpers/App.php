<?php
declare(strict_types=1);

/** Shared presentation, settings, and audit helpers. */
function project_base_path(): string
{
    $script = rawurldecode(str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? ''));
    $dir = rtrim(str_replace('\\', '/', dirname($script)), '/');
    if (str_ends_with($dir, '/backend/api')) $dir = substr($dir, 0, -12);
    elseif (str_ends_with($dir, '/api')) $dir = substr($dir, 0, -4);
    elseif (preg_match('#/(?:admin|website|auth)(?:/[^/]+)?$#', $dir)) {
        $parts = explode('/', $dir);
        $last = array_pop($parts);
        if (!in_array($last, ['admin', 'website', 'auth'], true)) {
            $parent = end($parts);
            if (in_array($parent, ['admin', 'website', 'auth'], true)) array_pop($parts);
        }
        $dir = implode('/', $parts);
    }
    return $dir === '' || $dir === '.' ? '' : $dir;
}

function app_url(string $path = '/'): string
{
    $trailing = strlen($path) > 1 && str_ends_with($path, '/') ? '/' : '';
    $full = project_base_path() . '/' . ltrim($path, '/');
    $segments = array_map('rawurlencode', explode('/', trim($full, '/')));
    return '/' . implode('/', $segments) . $trailing;
}

/** Absolute URL for provider callbacks and other external consumers. */
function absolute_app_url(string $path = '/', array $query = []): string
{
    $configured = trim((string)(trippers_env('TRIPPERS_APP_URL') ?: trippers_env('APP_BASE_URL') ?: ''));
    if ($configured !== '') {
        $configured = rtrim($configured, '/');
        if (!preg_match('#^https?://[A-Za-z0-9.\-]+(?::\d{1,5})?(?:/[^\s]*)?$#', $configured)) {
            $configured = '';
        }
    }
    if ($configured === '') {
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $host = (string)($_SERVER['HTTP_HOST'] ?? 'localhost');
        if (!preg_match('/^[A-Za-z0-9.\-]+(?::\d{1,5})?$/', $host)) $host = 'localhost';
        $configured = $scheme . '://' . $host;
    }
    $url = $configured . app_url($path);
    if ($query) {
        $url .= (str_contains($url, '?') ? '&' : '?') . http_build_query($query, '', '&', PHP_QUERY_RFC3986);
    }
    return $url;
}

function initials(string $name): string
{
    $parts = preg_split('/\s+/', trim($name)) ?: [];
    return strtoupper(substr($parts[0] ?? 'T', 0, 1) . substr($parts[1] ?? '', 0, 1));
}

function public_user(?array $user): ?array
{
    if (!$user) return null;
    return [
        'id' => (string)$user['id'], 'name' => $user['full_name'], 'username' => $user['username'] ?? '',
        'email' => $user['email'], 'phone' => $user['phone'] ?? '', 'contact' => $user['phone'] ?? '',
        'address' => $user['address'] ?? '', 'role' => $user['role'], 'status' => ucfirst($user['account_status']),
        'createdAt' => $user['created_at'] ?? '', 'lastLogin' => $user['last_login_at'] ?? '',
        'mustChangePassword' => !empty($user['must_change_password']),
        'avatar' => (string)($user['avatar'] ?? '') ?: initials($user['full_name']),
    ];
}

function store_settings(PDO $pdo): array
{
    return (array)setting('store', [
        'storeName' => 'Trippers Coffee', 'supportEmail' => 'hello@tripperscoffee.com',
        'phone' => '', 'address' => '', 'deliveryFee' => 60, 'taxRate' => 0.08, 'maintenanceMode' => false,
    ]);
}

function setting(string $key, mixed $fallback = null): mixed
{
    $stmt = db()->prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?');
    $stmt->execute([$key]);
    $raw = $stmt->fetchColumn();
    if ($raw === false) return $fallback;
    return json_decode((string)$raw, true) ?? $fallback;
}

function bump_version(): int
{
    $stmt = db()->prepare("UPDATE system_settings SET setting_value = JSON_SET(setting_value, '$.value', COALESCE(JSON_EXTRACT(setting_value, '$.value'), 0) + 1) WHERE setting_key = 'data_version'");
    $stmt->execute();
    return (int)(setting('data_version', ['value' => 1])['value'] ?? 1);
}

function audit(?array $user, string $action, string $target = '', string $details = '', ?string $entityType = null, ?int $entityId = null, ?string $oldValue = null, ?string $newValue = null): void
{
    $stmt = db()->prepare('INSERT INTO audit_logs (user_id, action, target, details, entity_type, entity_id, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([
        $user['id'] ?? null, mb_substr($action, 0, 80), mb_substr($target, 0, 190), mb_substr($details, 0, 1000),
        $entityType, $entityId, $oldValue === null ? null : mb_substr($oldValue, 0, 40),
        $newValue === null ? null : mb_substr($newValue, 0, 40),
    ]);
}

function user_pref_theme(int $userId): string
{
    $stmt = db()->prepare('SELECT theme_id FROM users WHERE id = ?');
    $stmt->execute([$userId]);
    $theme = $stmt->fetchColumn();
    return is_string($theme) && $theme !== '' ? $theme : 'espresso-gold';
}

function user_pref_preferences(int $userId): array
{
    $stmt = db()->prepare('SELECT preferences_json FROM users WHERE id = ?');
    $stmt->execute([$userId]);
    $raw = $stmt->fetchColumn();
    $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
    return is_array($decoded) ? $decoded : [];
}
