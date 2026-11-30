<?php
declare(strict_types=1);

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
    if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name) || getenv($name) !== false) continue;

    if (strlen($value) >= 2) {
        $quote = $value[0];
        if (($quote === '"' || $quote === "'") && $value[strlen($value) - 1] === $quote) {
            $value = substr($value, 1, -1);
            if ($quote === '"') $value = stripcslashes($value);
        }
    }

    putenv($name . '=' . $value);
    $_ENV[$name] = $value;
    $_SERVER[$name] = $value;
}
