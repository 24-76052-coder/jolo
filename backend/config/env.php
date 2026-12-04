<?php
declare(strict_types=1);

/** Read server environment values or values loaded from the private .env file. */
function trippers_env(string $name, ?string $default = null): ?string
{
    $value = getenv($name);
    if ($value !== false) return (string)$value;
    if (array_key_exists($name, $_ENV)) return (string)$_ENV[$name];
    if (array_key_exists($name, $_SERVER)) return (string)$_SERVER[$name];
    return $default;
}

/** Load simple KEY=value entries from the private project-root .env file. */
$envFile = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . '.env';
if (!is_file($envFile) || !is_readable($envFile)) return;

$lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
if (!is_array($lines)) return;

foreach ($lines as $line) {
    $line = trim($line);
    if ($line === '' || str_starts_with($line, '#')) continue;
    if (!str_contains($line, '=')) continue;

    [$name, $value] = explode('=', $line, 2);
    $name = trim($name);
    $value = trim($value);
    if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name)) continue;
    $serverValue = getenv($name);
    if ($serverValue !== false) {
        $_ENV[$name] = (string)$serverValue;
        $_SERVER[$name] = (string)$serverValue;
        continue;
    }

    if (strlen($value) >= 2) {
        $quote = $value[0];
        if (($quote === '"' || $quote === "'") && $value[strlen($value) - 1] === $quote) {
            $value = substr($value, 1, -1);
            if ($quote === '"') $value = stripcslashes($value);
        }
    }

    // InfinityFree disables putenv(); keep .env values in PHP's superglobals.
    $_ENV[$name] = $value;
    $_SERVER[$name] = $value;
}
