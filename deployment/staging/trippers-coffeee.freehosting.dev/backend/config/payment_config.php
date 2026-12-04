<?php
declare(strict_types=1);

/**
 * PayMongo configuration for online GCash payments.
 *
 * Secrets come only from the server environment or a git-ignored secrets file.
 * The webhook signing secret is different from the API secret key.
 */
$secretFile = __DIR__ . '/payment_secrets.php';
$secrets = is_file($secretFile) ? (require $secretFile) : [];
if (!is_array($secrets)) $secrets = [];

function trippers_payment_env(string $name, array $secrets, string $key): string
{
    $value = (string)(trippers_env($name) ?: '');
    if ($value === '' && isset($secrets[$key])) $value = (string)$secrets[$key];
    return trim($value);
}

$secretKey = trippers_payment_env('PAYMONGO_SECRET_KEY', $secrets, 'secretKey');
$webhookSecret = trippers_payment_env('PAYMONGO_WEBHOOK_SECRET', $secrets, 'webhookSecret');
$livemodeRaw = strtolower(trippers_payment_env('PAYMONGO_LIVEMODE', $secrets, 'livemode'));
$livemode = in_array($livemodeRaw, ['1', 'true', 'yes', 'live'], true);
$methodValue = trippers_env('PAYMONGO_PAYMENT_METHODS');
if ($methodValue === false || trim((string)$methodValue) === '') {
    $methodValue = $secrets['paymentMethods'] ?? ['gcash'];
}
$methodValues = is_array($methodValue) ? $methodValue : explode(',', (string)$methodValue);
$paymentMethods = array_values(array_unique(array_intersect(
    ['gcash', 'maya', 'card'],
    array_map(static fn($method): string => strtolower(trim((string)$method)), $methodValues)
)));

return [
    'secretKey' => $secretKey,
    'webhookSecret' => $webhookSecret,
    'enabled' => str_starts_with($secretKey, 'sk_test_') || str_starts_with($secretKey, 'sk_live_'),
    'livemode' => $livemode,
    'paymentMethods' => $paymentMethods,
    'apiUrl' => 'https://api.paymongo.com/v2/checkout_sessions',
    'connectTimeout' => 4,
    'timeout' => 15,
    'webhookTolerance' => 300,
];
