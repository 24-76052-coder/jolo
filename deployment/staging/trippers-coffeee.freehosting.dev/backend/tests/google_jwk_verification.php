<?php
declare(strict_types=1);

require_once __DIR__ . '/../services/GoogleAuthService.php';

$assertions = 0;
$assert = static function (bool $condition, string $message) use (&$assertions): void {
    $assertions++;
    if (!$condition) throw new RuntimeException($message);
};
$base64Url = static fn(string $value): string => rtrim(strtr(base64_encode($value), '+/', '-_'), '=');

// XAMPP's default OpenSSL config sometimes omits the RSA keygen section.
if (PHP_OS_FAMILY === 'Windows' && getenv('OPENSSL_CONF') === false) {
    $candidate = dirname(PHP_BINARY) . '/extras/openssl/openssl.cnf';
    if (is_file($candidate)) putenv('OPENSSL_CONF=' . $candidate);
}

$privateKey = openssl_pkey_new([
    'private_key_type' => OPENSSL_KEYTYPE_RSA,
    'private_key_bits' => 2048,
]);
if (!$privateKey) throw new RuntimeException('Could not create test RSA key.');
$keyDetails = openssl_pkey_get_details($privateKey);
if (!is_array($keyDetails) || !isset($keyDetails['rsa']['n'], $keyDetails['rsa']['e'])) {
    throw new RuntimeException('Could not read test RSA public key.');
}

$jwk = [
    'kty' => 'RSA',
    'use' => 'sig',
    'alg' => 'RS256',
    'kid' => 'test-key-id',
    'n' => $base64Url($keyDetails['rsa']['n']),
    'e' => $base64Url($keyDetails['rsa']['e']),
];
$pemMethod = new ReflectionMethod(GoogleAuthService::class, 'jwkPublicKeyPem');
$pemMethod->setAccessible(true);
$publicPem = $pemMethod->invoke(null, $jwk);
$assert(is_string($publicPem) && str_contains($publicPem, 'BEGIN PUBLIC KEY'), 'RSA JWK n/e should become an SPKI public key.');
$publicKey = openssl_pkey_get_public($publicPem);
$assert($publicKey !== false, 'OpenSSL should load the converted JWK public key.');
$assert($pemMethod->invoke(null, ['kty' => 'RSA']) === null, 'Incomplete RSA JWK must be rejected.');

$signedData = 'test.header.test.payload';
$signature = '';
$assert(openssl_sign($signedData, $signature, $privateKey, OPENSSL_ALGO_SHA256), 'Test RSA signing should succeed.');
$assert(openssl_verify($signedData, $signature, $publicKey, OPENSSL_ALGO_SHA256) === 1, 'Signature should verify against the converted JWK.');
$assert(openssl_verify($signedData . '.changed', $signature, $publicKey, OPENSSL_ALGO_SHA256) === 0, 'Modified content must fail signature verification.');

$validateMethod = new ReflectionMethod(GoogleAuthService::class, 'validatedIdentity');
$validateMethod->setAccessible(true);
$config = ['clientId' => 'test-client.apps.googleusercontent.com'];
$claims = [
    'iss' => 'https://accounts.google.com',
    'aud' => $config['clientId'],
    'exp' => time() + 3600,
    'iat' => time(),
    'email_verified' => true,
    'sub' => 'google-subject-test-123',
    'email' => 'customer@example.com',
    'name' => 'Test Customer',
];
$failure = '';
$args = [$claims, $config, &$failure];
$identity = $validateMethod->invokeArgs(null, $args);
$assert(is_array($identity) && $identity['email'] === 'customer@example.com', 'Verified customer claims should be accepted.');

$invalidCases = [
    ['aud' => 'another-client', 'reason' => 'audience_mismatch'],
    ['email_verified' => false, 'reason' => 'email_unverified'],
    ['iss' => 'https://not-google.example', 'reason' => 'issuer_mismatch'],
    ['exp' => time() - 1, 'reason' => 'token_expired'],
    ['sub' => '', 'reason' => 'subject_invalid'],
];
foreach ($invalidCases as $case) {
    $candidate = array_merge($claims, array_diff_key($case, ['reason' => true]));
    $failure = '';
    $args = [$candidate, $config, &$failure];
    $assert($validateMethod->invokeArgs(null, $args) === null, 'Invalid identity claims must be rejected.');
    $assert($failure === $case['reason'], 'Invalid claims should produce a safe category.');
}

// End-to-end verification against a locally served RSA JWK fixture.
$makeToken = static function (array $header, array $payload) use ($base64Url, $privateKey): string {
    $input = $base64Url((string)json_encode($header)) . '.' . $base64Url((string)json_encode($payload));
    $signature = '';
    if (!openssl_sign($input, $signature, $privateKey, OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('Could not sign test JWT.');
    }
    return $input . '.' . $base64Url($signature);
};
$header = ['alg' => 'RS256', 'kid' => 'test-key-id', 'typ' => 'JWT'];
$validToken = $makeToken($header, $claims);

$tmpDir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'trippers-google-test-' . bin2hex(random_bytes(5));
if (!mkdir($tmpDir, 0700, true)) throw new RuntimeException('Could not create JWKS fixture directory.');
file_put_contents($tmpDir . '/jwks.json', (string)json_encode(['keys' => [$jwk]]));
$router = <<<'PHP'
<?php
if (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) === '/certs') {
    header('Content-Type: application/json');
    echo file_get_contents(__DIR__ . '/jwks.json');
    return true;
}
http_response_code(404);
PHP;
file_put_contents($tmpDir . '/router.php', $router);

$port = random_int(19000, 20999);
$command = escapeshellarg(PHP_BINARY) . ' -S 127.0.0.1:' . $port
    . ' -t ' . escapeshellarg($tmpDir) . ' ' . escapeshellarg($tmpDir . '/router.php');
$pipes = [];
$server = proc_open($command, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
if (!is_resource($server)) throw new RuntimeException('Could not start JWKS fixture server.');
$ready = false;
for ($attempt = 0; $attempt < 50; $attempt++) {
    $socket = @stream_socket_client('tcp://127.0.0.1:' . $port, $errno, $errstr, 0.2);
    if ($socket) {
        fclose($socket);
        $ready = true;
        break;
    }
    usleep(100000);
}
$assert($ready, 'Local JWKS fixture server should start.');

try {
    $verifyMethod = new ReflectionMethod(GoogleAuthService::class, 'verifyIdToken');
    $verifyMethod->setAccessible(true);
    $flowConfig = [
        'clientId' => $config['clientId'],
        'certUrl' => 'http://127.0.0.1:' . $port . '/certs',
        'timeout' => 5,
        'connectTimeout' => 2,
    ];

    $failure = '';
    $args = [$validToken, $flowConfig, &$failure];
    $assert(is_array($verifyMethod->invokeArgs(null, $args)), 'Valid RSA JWK ID token should verify end to end.');
    $assert($failure === '', 'Successful verification should clear the failure category.');

    $parts = explode('.', $validToken);
    $parts[1] = $base64Url((string)json_encode(array_merge($claims, ['email' => 'attacker@example.com'])));
    $tamperedToken = implode('.', $parts);
    $failure = '';
    $args = [$tamperedToken, $flowConfig, &$failure];
    $assert($verifyMethod->invokeArgs(null, $args) === null, 'Tampered ID token must be rejected.');
    $assert($failure === 'signature_invalid', 'Tampering should report a safe category.');

    $unknownKeyToken = $makeToken(array_merge($header, ['kid' => 'unknown-key']), $claims);
    $failure = '';
    $args = [$unknownKeyToken, $flowConfig, &$failure];
    $assert($verifyMethod->invokeArgs(null, $args) === null, 'Unknown signing key must be rejected.');
    $assert($failure === 'signing_key_not_found', 'Unknown key should report a safe key category.');

    $unverifiedToken = $makeToken($header, array_merge($claims, ['email_verified' => false]));
    $failure = '';
    $args = [$unverifiedToken, $flowConfig, &$failure];
    $assert($verifyMethod->invokeArgs(null, $args) === null, 'Unverified email must be rejected end to end.');
    $assert($failure === 'email_unverified', 'Unverified email should report a safe category.');
} finally {
    if (is_resource($server)) {
        foreach ($pipes as $pipe) {
            if (is_resource($pipe)) fclose($pipe);
        }
        $status = proc_get_status($server);
        if ($status['running'] ?? false) {
            if (PHP_OS_FAMILY === 'Windows') {
                exec('taskkill /PID ' . (int)$status['pid'] . ' /T /F >NUL 2>NUL');
            } else {
                proc_terminate($server, 9);
            }
        }
    }
    array_map('unlink', glob($tmpDir . '/*') ?: []);
    @rmdir($tmpDir);
}

echo 'Google JWK verification checks passed (' . $assertions . ' assertions).' . PHP_EOL;
