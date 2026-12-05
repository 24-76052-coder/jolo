<?php
declare(strict_types=1);

/** Minimal authenticated SMTP sender for hosts where PHP mail() is unavailable. */
final class SmtpMailer
{
    public static function send(string $from, string $to, string $subject, string $body): void
    {
        $host = trim((string)(trippers_env('TRIPPERS_SMTP_HOST') ?? ''));
        $port = (int)(trippers_env('TRIPPERS_SMTP_PORT') ?: 587);
        $username = trim((string)(trippers_env('TRIPPERS_SMTP_USER') ?? ''));
        $password = (string)(trippers_env('TRIPPERS_SMTP_PASSWORD') ?? '');
        if ($host === '' || !preg_match('/^[A-Za-z0-9.-]+$/', $host) || $port < 1 || $port > 65535
            || $username === '' || $password === '' || !valid_email($from) || !valid_email($to)) {
            throw new RuntimeException('SMTP password reset settings are incomplete.');
        }

        $socket = @stream_socket_client("tcp://{$host}:{$port}", $errno, $error, 15, STREAM_CLIENT_CONNECT);
        if (!is_resource($socket)) throw new RuntimeException('Could not connect to the configured SMTP server.');
        stream_set_timeout($socket, 15);

        try {
            self::expect($socket, [220]);
            $domain = parse_url((string)(trippers_env('TRIPPERS_APP_URL') ?? ''), PHP_URL_HOST) ?: 'localhost';
            self::command($socket, "EHLO {$domain}", [250]);
            self::command($socket, 'STARTTLS', [220]);
            if (stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) {
                throw new RuntimeException('Could not establish SMTP TLS.');
            }
            self::command($socket, "EHLO {$domain}", [250]);
            self::command($socket, 'AUTH LOGIN', [334]);
            self::command($socket, base64_encode($username), [334]);
            self::command($socket, base64_encode($password), [235]);
            self::command($socket, "MAIL FROM:<{$from}>", [250]);
            self::command($socket, "RCPT TO:<{$to}>", [250, 251]);
            self::command($socket, 'DATA', [354]);

            $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
            $headers = [
                "From: Trippers Coffee <{$from}>",
                "To: <{$to}>",
                "Subject: {$encodedSubject}",
                'Date: ' . date(DATE_RFC2822),
                'MIME-Version: 1.0',
                'Content-Type: text/plain; charset=UTF-8',
                'Content-Transfer-Encoding: 8bit',
            ];
            $message = implode("\r\n", $headers) . "\r\n\r\n" . str_replace(["\r\n", "\r"], "\n", $body);
            $message = preg_replace('/^\./m', '..', $message) ?? $message;
            if (fwrite($socket, str_replace("\n", "\r\n", $message) . "\r\n.\r\n") === false) {
                throw new RuntimeException('Could not send the SMTP message.');
            }
            self::expect($socket, [250]);
            self::command($socket, 'QUIT', [221]);
        } finally {
            fclose($socket);
        }
    }

    private static function command($socket, string $command, array $expected): void
    {
        if (fwrite($socket, $command . "\r\n") === false) throw new RuntimeException('SMTP command failed.');
        self::expect($socket, $expected);
    }

    private static function expect($socket, array $expected): void
    {
        $code = 0;
        do {
            $line = fgets($socket, 2048);
            if ($line === false || strlen($line) < 3 || !ctype_digit(substr($line, 0, 3))) {
                throw new RuntimeException('The SMTP server returned an invalid response.');
            }
            $code = (int)substr($line, 0, 3);
        } while (isset($line[3]) && $line[3] === '-');

        if (!in_array($code, $expected, true)) throw new RuntimeException("The SMTP server rejected a command ({$code}).");
    }
}
