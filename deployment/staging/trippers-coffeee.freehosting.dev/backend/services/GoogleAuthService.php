<?php
declare(strict_types=1);

/**
 * Google OAuth helpers for customer sign-in.
 *
 * Credentials are read from the private .env file (or real environment
 * variables). Nothing here exposes the client secret, an authorization code,
 * or a token in a diagnostic, a log, or a browser response.
 */
final class GoogleAuthService
{
    /** @var array<string, array{keys: array, expires: int}>|null */
    private static ?array $jwksCache = null;

    public static function config(): array
    {
        $domain = strtolower(trim((string)(trippers_env('GOOGLE_ALLOWED_DOMAIN') ?: 'gmail.com')));
        $clientId = trim((string)(trippers_env('GOOGLE_CLIENT_ID') ?: ''));
        $clientSecret = trim((string)(trippers_env('GOOGLE_CLIENT_SECRET') ?: ''));
        return [
            // Legacy keys used by the current controller.
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
            'domain' => $domain !== '' ? $domain : 'gmail.com',
            // Verification keys used by the hardened flow.
            'clientId' => $clientId,
            'clientSecret' => $clientSecret,
            'certUrl' => trim((string)(trippers_env('GOOGLE_CERT_URL') ?: ''))
                ?: 'https://www.googleapis.com/oauth2/v3/certs',
            'connectTimeout' => 5,
            'timeout' => 15,
            'enabled' => $clientId !== '' && $clientSecret !== '',
        ];
    }

    public static function isConfigured(): bool
    {
        $config = self::config();
        return $config['client_id'] !== '' && $config['client_secret'] !== '';
    }

    /** Safe, non-sensitive diagnostic for the browser. */
    public static function publicConfig(): array
    {
        return ['enabled' => self::isConfigured()];
    }

    public static function authorizationUrl(string $redirectUri, string $state): string
    {
        $config = self::config();
        $query = http_build_query([
            'client_id' => $config['client_id'],
            'redirect_uri' => $redirectUri,
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'state' => $state,
            'prompt' => 'select_account',
            'access_type' => 'online',
        ], '', '&', PHP_QUERY_RFC3986);
        return 'https://accounts.google.com/o/oauth2/v2/auth?' . $query;
    }

    /**
     * Exchange the one-time code, verify the signed ID token, and return only
     * verified identity claims. The code and tokens are never returned.
     *
     * @throws RuntimeException with a safe failure category only.
     */
    public static function verifyCode(string $code, string $redirectUri): array
    {
        $config = self::config();
        $tokens = self::exchangeCode($code, $redirectUri, $config);
        $idToken = (string)($tokens['id_token'] ?? '');
        if ($idToken === '') {
            throw new RuntimeException('id_token_missing');
        }
        $failure = '';
        $identity = self::verifyIdToken($idToken, $config, $failure);
        if ($identity === null) {
            throw new RuntimeException($failure !== '' ? $failure : 'id_token_invalid');
        }
        return $identity;
    }

    /** Whitelist failure categories so raw errors never reach a log or URL. */
    public static function safeFailureCategory(string $message): string
    {
        $allowed = [
            'token_exchange_failed', 'id_token_missing', 'token_malformed',
            'unsupported_algorithm', 'signing_key_not_found', 'signature_invalid',
            'issuer_mismatch', 'audience_mismatch', 'token_expired',
            'email_unverified', 'subject_invalid', 'jwks_unavailable',
            'id_token_invalid', 'google_verification_failed',
        ];
        return in_array($message, $allowed, true) ? $message : 'google_verification_failed';
    }

    public static function exchangeCode(string $code, string $redirectUri, ?array $config = null): array
    {
        $config ??= self::config();
        $composerToken = self::exchangeViaComposer($code, $redirectUri, $config);
        if (is_array($composerToken) && !empty($composerToken['id_token'])) {
            return $composerToken;
        }
        $body = http_build_query([
            'code' => $code,
            'client_id' => $config['client_id'],
            'client_secret' => $config['client_secret'],
            'redirect_uri' => $redirectUri,
            'grant_type' => 'authorization_code',
        ], '', '&', PHP_QUERY_RFC3986);
        $tokens = self::request('https://oauth2.googleapis.com/token', $body, $config);
        if (empty($tokens['id_token'])) {
            throw new RuntimeException('token_exchange_failed');
        }
        return $tokens;
    }

    /** Kept for compatibility with older call sites. Prefer verifyCode(). */
    public static function userInfo(string $accessToken): array
    {
        $url = 'https://www.googleapis.com/oauth2/v3/userinfo?access_token=' . rawurlencode($accessToken);
        return self::request($url, null, self::config());
    }

    /**
     * Verify an RS256 Google ID token against Google's published JWKS.
     * Supports both certificate-chain (x5c) and RSA modulus/exponent (n/e) keys.
     */
    private static function verifyIdToken(string $token, array $config, ?string &$failure): ?array
    {
        $failure = '';
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            $failure = 'token_malformed';
            return null;
        }
        $header = json_decode((string)self::base64UrlDecode($parts[0]), true);
        $claims = json_decode((string)self::base64UrlDecode($parts[1]), true);
        $signature = self::base64UrlDecode($parts[2]);
        if (!is_array($header) || !is_array($claims) || !is_string($signature)) {
            $failure = 'token_malformed';
            return null;
        }
        if (($header['alg'] ?? '') !== 'RS256' || !is_string($header['kid'] ?? null)) {
            $failure = 'unsupported_algorithm';
            return null;
        }

        $jwks = self::jwks($config);
        if ($jwks === null) {
            $failure = 'jwks_unavailable';
            return null;
        }
        $jwk = null;
        foreach ($jwks as $candidate) {
            if (($candidate['kid'] ?? null) === $header['kid']) {
                $jwk = $candidate;
                break;
            }
        }
        if ($jwk === null) {
            $failure = 'signing_key_not_found';
            return null;
        }
        $publicKey = self::jwkPublicKeyPem($jwk);
        $key = $publicKey !== null ? openssl_pkey_get_public($publicKey) : false;
        if ($key === false) {
            $failure = 'signing_key_not_found';
            return null;
        }
        $signed = $parts[0] . '.' . $parts[1];
        $valid = openssl_verify($signed, $signature, $key, OPENSSL_ALGO_SHA256);
        if ($valid !== 1) {
            $failure = 'signature_invalid';
            return null;
        }

        $identity = self::validatedIdentity($claims, $config, $failure);
        return $identity;
    }

    /** Validate issuer, audience, expiry, verified email, and subject. */
    private static function validatedIdentity(array $claims, array $config, ?string &$failure): ?array
    {
        $issuer = (string)($claims['iss'] ?? '');
        $issuers = ['https://accounts.google.com', 'accounts.google.com'];
        if (!in_array($issuer, $issuers, true)) {
            $failure = 'issuer_mismatch';
            return null;
        }
        $audience = (string)($claims['aud'] ?? '');
        if ($audience === '' || $audience !== (string)$config['clientId']) {
            $failure = 'audience_mismatch';
            return null;
        }
        $now = time();
        if ((int)($claims['exp'] ?? 0) <= $now || (int)($claims['iat'] ?? 0) > $now + 60) {
            $failure = 'token_expired';
            return null;
        }
        $email = strtolower(trim((string)($claims['email'] ?? '')));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || empty($claims['email_verified'])) {
            $failure = 'email_unverified';
            return null;
        }
        $subject = trim((string)($claims['sub'] ?? ''));
        if ($subject === '') {
            $failure = 'subject_invalid';
            return null;
        }
        $name = trim((string)($claims['name'] ?? ''));
        if ($name === '') {
            $name = trim((string)($claims['given_name'] ?? '') . ' ' . (string)($claims['family_name'] ?? ''));
        }
        $failure = '';
        return [
            'email' => $email,
            'email_verified' => true,
            'sub' => $subject,
            'name' => $name,
        ];
    }

    /** Build an SPKI public key PEM from an x5c certificate or RSA n/e JWK. */
    private static function jwkPublicKeyPem(array $jwk): ?string
    {
        $chain = $jwk['x5c'] ?? null;
        if (is_array($chain) && is_string($chain[0] ?? null) && $chain[0] !== '') {
            $cert = "-----BEGIN CERTIFICATE-----\n"
                . chunk_split(preg_replace('/\s+/', '', $chain[0]), 64, "\n")
                . "-----END CERTIFICATE-----\n";
            $key = openssl_pkey_get_public($cert);
            if ($key !== false) return $cert;
        }
        if (($jwk['kty'] ?? '') !== 'RSA') return null;
        $n = self::base64UrlDecode((string)($jwk['n'] ?? ''));
        $e = self::base64UrlDecode((string)($jwk['e'] ?? ''));
        if (!is_string($n) || !is_string($e) || $n === '' || $e === '') return null;

        $length = static function (int $size): string {
            if ($size < 128) return chr($size);
            $bytes = '';
            while ($size > 0) { $bytes = chr($size % 256) . $bytes; $size = intdiv($size, 256); }
            return chr(0x80 | strlen($bytes)) . $bytes;
        };
        $integer = static function (string $value) use ($length): string {
            $value = ltrim($value, "\x00");
            if ($value === '') $value = "\x00";
            if ((ord($value[0]) & 0x80) !== 0) $value = "\x00" . $value;
            return "\x02" . $length(strlen($value)) . $value;
        };
        $rsa = "\x30" . $length(strlen($integer($n) . $integer($e))) . $integer($n) . $integer($e);
        $bitString = "\x00" . $rsa;
        $algorithm = "\x30\x0d\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00";
        $spkiBody = $algorithm . "\x03" . $length(strlen($bitString)) . $bitString;
        $spki = "\x30" . $length(strlen($spkiBody)) . $spkiBody;
        return "-----BEGIN PUBLIC KEY-----\n"
            . chunk_split(base64_encode($spki), 64, "\n")
            . "-----END PUBLIC KEY-----\n";
    }

    private static function jwks(array $config): ?array
    {
        $cached = self::$jwksCache[(string)$config['certUrl']] ?? null;
        if (is_array($cached) && $cached['expires'] > time()) return $cached['keys'];
        $response = self::get((string)$config['certUrl'], $config);
        if ($response === null) return null;
        $decoded = json_decode((string)$response['raw'], true);
        if (!is_array($decoded) || !is_array($decoded['keys'] ?? null)) return null;
        self::$jwksCache[(string)$config['certUrl']] = ['keys' => $decoded['keys'], 'expires' => time() + 300];
        return $decoded['keys'];
    }

    /** Composer is used only when a complete autoloader is present. */
    private static function exchangeViaComposer(string $code, string $redirectUri, array $config): ?array
    {
        $autoload = dirname(__DIR__, 2) . '/vendor/autoload.php';
        $clientSource = dirname(__DIR__, 2) . '/vendor/google/apiclient/src/Client.php';
        if (!is_file($autoload) || !is_file($clientSource)) return null;
        require_once $autoload;
        if (!class_exists('\\Google\\Client')) return null;
        try {
            $client = new \Google\Client();
            $client->setClientId((string)$config['clientId']);
            $client->setClientSecret((string)$config['clientSecret']);
            $client->setRedirectUri($redirectUri);
            $token = $client->fetchAccessTokenWithAuthCode($code);
            return is_array($token) && !empty($token['id_token']) ? $token : null;
        } catch (\Throwable $error) {
            // Fall back to the native verifier; never expose the error or code.
            return null;
        }
    }

    private static function base64UrlDecode(string $value): ?string
    {
        $remainder = strlen($value) % 4;
        if ($remainder === 1) return null;
        if ($remainder > 0) $value .= str_repeat('=', 4 - $remainder);
        $decoded = base64_decode(strtr($value, '-_', '+/'), true);
        return $decoded === false ? null : $decoded;
    }

    private static function request(string $url, ?string $postBody, array $config): array
    {
        if (!function_exists('curl_init')) {
            throw new RuntimeException('token_exchange_failed');
        }
        $handle = curl_init($url);
        if ($handle === false) {
            throw new RuntimeException('token_exchange_failed');
        }
        curl_setopt_array($handle, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => (int)($config['timeout'] ?? 15),
            CURLOPT_CONNECTTIMEOUT => (int)($config['connectTimeout'] ?? 5),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_USERAGENT => 'TrippersCoffee/2.0',
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
        ]);
        if ($postBody !== null) {
            curl_setopt($handle, CURLOPT_POST, true);
            curl_setopt($handle, CURLOPT_POSTFIELDS, $postBody);
            curl_setopt($handle, CURLOPT_HTTPHEADER, [
                'Accept: application/json',
                'Content-Type: application/x-www-form-urlencoded',
            ]);
        }
        $body = curl_exec($handle);
        $status = (int)curl_getinfo($handle, CURLINFO_HTTP_CODE);
        curl_close($handle);
        if (!is_string($body) || $status < 200 || $status >= 300) {
            throw new RuntimeException('token_exchange_failed');
        }
        $data = json_decode($body, true);
        if (!is_array($data)) {
            throw new RuntimeException('token_exchange_failed');
        }
        return $data;
    }

    private static function get(string $url, array $config): ?array
    {
        if (!function_exists('curl_init')) return null;
        $handle = curl_init($url);
        if ($handle === false) return null;
        curl_setopt_array($handle, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => (int)($config['timeout'] ?? 15),
            CURLOPT_CONNECTTIMEOUT => (int)($config['connectTimeout'] ?? 5),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
        ]);
        $body = curl_exec($handle);
        $status = (int)curl_getinfo($handle, CURLINFO_HTTP_CODE);
        curl_close($handle);
        if (!is_string($body) || $status < 200 || $status >= 300) return null;
        return ['raw' => $body];
    }
}
