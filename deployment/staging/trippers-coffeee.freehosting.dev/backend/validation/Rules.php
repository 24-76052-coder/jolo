<?php
declare(strict_types=1);

/** Reusable input validation primitives shared by every controller. */
function valid_email(string $email): bool
{
    return filter_var($email, FILTER_VALIDATE_EMAIL) !== false && mb_strlen($email) <= 190;
}

function valid_username(string $username): bool
{
    return preg_match('/^[a-z0-9_.-]{3,40}$/', $username) === 1;
}

function valid_date(string $value): bool
{
    return preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1;
}

function one_of(mixed $value, array $allowed): bool
{
    return in_array($value, $allowed, true);
}

function bounded_text(mixed $value, int $max, int $min = 0): string
{
    $text = mb_substr(trim((string)$value), 0, $max);
    return mb_strlen($text) >= $min ? $text : '';
}
