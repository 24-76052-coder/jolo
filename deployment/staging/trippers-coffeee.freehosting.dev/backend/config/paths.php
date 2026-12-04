<?php
declare(strict_types=1);

/** Central filesystem and public path helpers for the whole application. */
function project_root_path(): string
{
    return dirname(__DIR__, 2);
}

/** Absolute filesystem directory for a public upload category. */
function upload_dir(string $type): string
{
    $allowed = ['products', 'categories', 'promotions', 'profiles'];
    if (!in_array($type, $allowed, true)) {
        throw new InvalidArgumentException('Unknown upload type.');
    }
    $dir = project_root_path() . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . $type;
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    return $dir;
}

/** Project-relative public path stored in the database for an uploaded file. */
function public_upload_path(string $type, string $filename): string
{
    return 'uploads/' . rawurlencode($type) . '/' . rawurlencode($filename);
}

/** Public URL for a centralized shared asset. */
function asset_url(string $path): string
{
    return app_url('shared/assets/' . ltrim($path, '/'));
}

/** Public URL for an uploaded file stored in the database. */
function upload_url(string $type, string $filename): string
{
    return app_url(public_upload_path($type, $filename));
}

/** Public URL for the clean API front controller. */
function api_url(string $path = ''): string
{
    return app_url('api/' . ltrim($path, '/'));
}
