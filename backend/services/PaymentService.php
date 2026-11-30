<?php
declare(strict_types=1);

/**
 * PayMongo GCash integration for online delivery orders.
 *
 * A provider redirect is never treated as payment proof. Only a verified
 * webhook or a server-side retrieval from PayMongo can mark a payment paid.
 */
final class PaymentService
{
    private const GCASH_SESSION_URL = 'https://api.paymongo.com/v2/checkout_sessions';
    private const GCASH_RETRIEVE_URL = 'https://api.paymongo.com/v1/checkout_sessions/';
    private static ?array $cachedConfig = null;

    public static function publicConfig(): array
    {
        $config = self::config(false);
        $methods = [
            'GCash' => $config['enabled'] && in_array('gcash', $config['paymentMethods'], true),
            'Maya' => $config['enabled'] && in_array('maya', $config['paymentMethods'], true),
            'Card' => $config['enabled'] && in_array('card', $config['paymentMethods'], true),
        ];
        return [
            'enabled' => $methods['GCash'],
            'livemode' => (bool)$config['livemode'],
            'methods' => $methods,
            'message' => $config['enabled']
                ? 'Online methods are available only when enabled on the PayMongo account and listed in PAYMONGO_PAYMENT_METHODS.'
                : 'Online payments are not configured yet. Cash is available; ask the administrator to configure PayMongo.',
        ];
    }

    public static function startGcash(PDO $pdo, string $orderNumber, array $actor): array
    {
        return self::startOnline($pdo, $orderNumber, $actor, 'GCash');
    }

    public static function startOnline(PDO $pdo, string $orderNumber, array $actor, string $method): array
    {
        $providerTypes = ['GCash' => 'gcash', 'Maya' => 'paymaya', 'Card' => 'card'];
        if (!isset($providerTypes[$method])) fail(422, 'Choose GCash, Maya, or Card for online payment.');
        $config = self::config();
        if (!in_array(strtolower($method === 'Maya' ? 'maya' : $method), $config['paymentMethods'], true)) {
            fail(503, $method . ' is not enabled for this PayMongo account. Choose another payment method.');
        }
        $payment = self::orderPayment($pdo, $orderNumber, $actor);
        if ($payment['payment_method'] !== $method) fail(422, 'This order was not placed with ' . $method . '.');
        if ($payment['channel'] === 'pos' && !in_array($actor['role'] ?? '', ['admin', 'cashier'], true)) fail(403, 'Staff access is required for this payment.');
        if ($payment['payment_status'] === 'paid') {
            return ['ok' => true, 'status' => 'paid', 'orderNumber' => $orderNumber, 'alreadyPaid' => true];
        }
        if ($payment['payment_status'] !== 'pending') fail(409, 'This payment can no longer be started.');

        if (!empty($payment['provider_reference'])) {
            $session = self::retrieveSession((string)$payment['provider_reference'], $config);
            $attributes = $session['data']['attributes'] ?? [];
            if (self::sessionPaid($attributes)) {
                self::markPaid(
                    $pdo,
                    (string)$payment['provider_reference'],
                    'server-status-check',
                    self::paidPaymentId($attributes),
                    self::sessionPaidAmount($attributes),
                    (bool)($attributes['livemode'] ?? $config['livemode'])
                );
                return ['ok' => true, 'status' => 'paid', 'orderNumber' => $orderNumber, 'alreadyPaid' => true];
            }
            $checkoutUrl = (string)($attributes['checkout_url'] ?? '');
            if ($checkoutUrl !== '' && str_starts_with($checkoutUrl, 'https://')) {
                return ['ok' => true, 'status' => 'pending', 'checkoutUrl' => $checkoutUrl, 'orderNumber' => $orderNumber];
            }
        }

        $amountCents = (int)round(((float)$payment['total_amount']) * 100);
        if ($amountCents < 100 || $amountCents > 10000000) {
            fail(422, 'The order total is outside the supported GCash payment range.');
        }

        $isPos = $payment['channel'] === 'pos';
        $successUrl = $isPos
            ? absolute_app_url('staff/pos/', ['payment' => 'return', 'order' => $orderNumber])
            : absolute_app_url('website/order-success.html', ['gcash' => 'return', 'order' => $orderNumber]);
        $cancelUrl = $isPos
            ? absolute_app_url('staff/pos/', ['payment' => 'cancel', 'order' => $orderNumber])
            : absolute_app_url('website/checkout.html', ['gcash' => 'cancel', 'order' => $orderNumber]);
        $payload = [
            'data' => [
                'attributes' => [
                    'line_items' => [[
                        'name' => 'Trippers Coffee order ' . $orderNumber,
                        'amount' => $amountCents,
                        'currency' => 'PHP',
                        'quantity' => 1,
                    ]],
                    'payment_method_types' => [$providerTypes[$method]],
                    'success_url' => $successUrl,
                    'cancel_url' => $cancelUrl,
                    'reference_number' => $orderNumber,
                    'metadata' => [
                        'order_number' => $orderNumber,
                        'customer_id' => (string)$actor['id'],
                    ],
                ],
            ],
        ];
        $idempotency = strtolower($method) . '_' . substr(hash('sha256', $orderNumber . '|' . (int)$payment['payment_id']), 0, 56);
        $response = self::request('POST', self::GCASH_SESSION_URL, $payload, $idempotency, $config);
        $sessionId = (string)($response['data']['id'] ?? '');
        $checkoutUrl = (string)($response['data']['attributes']['checkout_url'] ?? '');
        if ($sessionId === '' || !str_starts_with($checkoutUrl, 'https://')) {
            error_log('PayMongo checkout response missing session URL for ' . $orderNumber);
            fail(502, 'The payment provider did not return a checkout link. Your order is saved as pending; please contact the store.');
        }
        $expires = date('Y-m-d H:i:s', time() + 4 * 3600);
        $pdo->prepare(
            'UPDATE payments SET payment_provider=?, provider_reference=?, provider_status=?, gcash_expires_at=?, metadata_json=? WHERE id=?'
        )->execute([
            'paymongo', $sessionId, (string)($response['data']['attributes']['status'] ?? 'active'),
            $expires, json_encode(['amount' => $amountCents, 'currency' => 'PHP'], JSON_UNESCAPED_UNICODE),
            (int)$payment['payment_id'],
        ]);
        audit($actor, 'payment.' . strtolower($method) . '_start', $orderNumber, 'PayMongo ' . $method . ' checkout session created');
        return [
            'ok' => true,
            'status' => 'pending',
            'checkoutUrl' => $checkoutUrl,
            'orderNumber' => $orderNumber,
            'sessionId' => $sessionId,
            'expiresAt' => $expires,
        ];
    }

    public static function status(PDO $pdo, string $orderNumber, array $actor): array
    {
        $payment = self::orderPayment($pdo, $orderNumber, $actor);
        if (in_array($payment['payment_status'], ['paid', 'failed', 'refunded'], true)) {
            return self::statusPayload($pdo, $orderNumber);
        }
        $config = self::config(false);
        $methodKey = strtolower((string)$payment['payment_method']);
        if ($methodKey === 'maya') $methodKey = 'maya';
        if (!empty($payment['provider_reference']) && $config['enabled'] && in_array($methodKey, $config['paymentMethods'], true)) {
            $session = self::retrieveSession((string)$payment['provider_reference'], $config);
            $attributes = $session['data']['attributes'] ?? [];
            if (self::sessionPaid($attributes)) {
                self::markPaid(
                    $pdo,
                    (string)$payment['provider_reference'],
                    'server-status-check',
                    self::paidPaymentId($attributes),
                    self::sessionPaidAmount($attributes),
                    (bool)($attributes['livemode'] ?? $config['livemode'])
                );
            } elseif (self::sessionFailed($attributes)) {
                self::markFailed($pdo, (string)$payment['provider_reference'], (string)($payment['provider_reference'] . ':failed'));
            }
        }
        return self::statusPayload($pdo, $orderNumber);
    }

    /** Verify a PayMongo webhook before reading or acting on its payload. */
    public static function verifyWebhook(string $rawBody): bool
    {
        $config = self::config(false);
        if ($config['webhookSecret'] === '') return false;
        $header = (string)($_SERVER['HTTP_PAYMONGO_SIGNATURE'] ?? '');
        if ($header === '' && function_exists('getallheaders')) {
            foreach (getallheaders() as $name => $value) {
                if (strcasecmp($name, 'PayMongo-Signature') === 0) { $header = (string)$value; break; }
            }
        }
        $parts = [];
        foreach (explode(',', $header) as $part) {
            $pair = explode('=', trim($part), 2);
            if (count($pair) === 2) $parts[$pair[0]] = $pair[1];
        }
        $timestamp = (string)($parts['t'] ?? '');
        $signature = $config['livemode'] ? (string)($parts['li'] ?? '') : (string)($parts['te'] ?? '');
        if ($timestamp === '' || $signature === '' || !ctype_digit($timestamp)) return false;
        if (abs(time() - (int)$timestamp) > (int)$config['webhookTolerance']) return false;
        $expected = hash_hmac('sha256', $timestamp . '.' . $rawBody, $config['webhookSecret']);
        return hash_equals($expected, $signature);
    }

    /**
     * Process an already-verified webhook payload.
     * Returns true when the event was recognised and safely handled.
     */
    public static function handleWebhook(string $rawBody): bool
    {
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) return false;
        $event = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $attributes = is_array($event['attributes'] ?? null) ? $event['attributes'] : [];
        $type = (string)($attributes['type'] ?? '');
        $eventId = (string)($event['id'] ?? '');
        if ($type === '') return false;

        if ($type === 'checkout_session.payment.paid') {
            $session = is_array($attributes['data'] ?? null) ? $attributes['data'] : [];
            $sessionAttributes = is_array($session['attributes'] ?? null) ? $session['attributes'] : [];
            $sessionId = (string)($session['id'] ?? '');
            $reference = (string)($sessionAttributes['reference_number'] ?? '');
            $paidAmount = self::sessionPaidAmount($sessionAttributes);
            $paymentId = self::paidPaymentId($sessionAttributes);
            return self::markPaid(
                db(), $sessionId, $eventId, $paymentId, $paidAmount,
                (bool)($attributes['livemode'] ?? self::publicConfig()['livemode'])
            );
        }
        if (str_ends_with($type, '.payment.failed') || $type === 'payment.failed') {
            $object = is_array($attributes['data'] ?? null) ? $attributes['data'] : [];
            $objectAttributes = is_array($object['attributes'] ?? null) ? $object['attributes'] : [];
            $metadata = is_array($objectAttributes['metadata'] ?? null) ? $objectAttributes['metadata'] : [];
            $reference = (string)($metadata['order_number'] ?? $objectAttributes['reference_number'] ?? '');
            return self::markFailed(db(), '', $eventId, $reference);
        }
        return false;
    }

    public static function markPaid(
        PDO $pdo,
        string $sessionId,
        string $eventId,
        string $providerPaymentId,
        int $amountCents,
        bool $livemode
    ): bool {
        if ($sessionId === '' || $eventId === '' || $livemode !== (bool)self::publicConfig()['livemode']) return false;
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare(
                'SELECT p.id, p.payment_method, p.payment_status, p.provider_event_id, o.id order_id, o.order_number, o.total_amount, o.customer_id, o.order_status, o.channel
                 FROM payments p JOIN orders o ON o.id=p.order_id
                 WHERE p.provider_reference=? LIMIT 1 FOR UPDATE'
            );
            $stmt->execute([$sessionId]);
            $row = $stmt->fetch();
            if (!$row) {
                $pdo->rollBack();
                return false;
            }
            if ((int)round(((float)$row['total_amount']) * 100) !== $amountCents) {
                $pdo->rollBack();
                error_log('PayMongo amount mismatch for ' . $row['order_number']);
                return false;
            }
            if ($row['payment_status'] === 'paid') {
                $pdo->rollBack();
                return true;
            }
            $pdo->prepare(
                "UPDATE payments SET payment_provider='paymongo', payment_status='paid', amount_paid=?,
                    provider_payment_id=?, provider_event_id=?, provider_status='paid', paid_at=NOW()
                 WHERE id=? AND payment_status<>'paid'"
            )->execute([(float)$row['total_amount'], $providerPaymentId, mb_substr($eventId, 0, 190), (int)$row['id']]);
            bump_version();
            $methodKey = strtolower((string)$row['payment_method']);
            audit(['id' => $row['customer_id']], 'payment.' . $methodKey . '_paid', (string)$row['order_number'], 'PayMongo ' . (string)$row['payment_method'] . ' payment confirmed by provider');
            if ($row['channel'] === 'online' && in_array($row['order_status'], ['Delivered', 'Completed'], true)) {
                WebsiteAnalyticsService::completedOrder($pdo, (int)$row['id'], $row['customer_id'] ? (int)$row['customer_id'] : null);
            }
            $pdo->commit();
            return true;
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            error_log('PayMongo paid update failed: ' . $error->getMessage());
            return false;
        }
    }

    public static function markFailed(PDO $pdo, string $sessionId, string $eventId, string $reference = ''): bool
    {
        if ($eventId === '') return false;
        $pdo->beginTransaction();
        try {
            $sql = 'SELECT p.id, p.payment_method, p.payment_status, o.order_number, o.customer_id
                    FROM payments p JOIN orders o ON o.id=p.order_id WHERE ';
            $params = [];
            if ($sessionId !== '') { $sql .= 'p.provider_reference=?'; $params[] = $sessionId; }
            elseif ($reference !== '') { $sql .= 'o.order_number=?'; $params[] = $reference; }
            else {
                $pdo->rollBack();
                return false;
            }
            $sql .= ' LIMIT 1 FOR UPDATE';
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $row = $stmt->fetch();
            if (!$row || $row['payment_status'] !== 'pending') {
                $pdo->rollBack();
                return false;
            }
            $pdo->prepare(
                "UPDATE payments SET payment_provider='paymongo', payment_status='failed',
                    provider_event_id=?, provider_status='failed' WHERE id=? AND payment_status='pending'"
            )->execute([mb_substr($eventId, 0, 190), (int)$row['id']]);
            bump_version();
            $methodKey = strtolower((string)$row['payment_method']);
            audit(['id' => $row['customer_id']], 'payment.' . $methodKey . '_failed', (string)$row['order_number'], 'PayMongo ' . (string)$row['payment_method'] . ' payment failed');
            $pdo->commit();
            return true;
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            error_log('PayMongo failed update failed: ' . $error->getMessage());
            return false;
        }
    }

    private static function statusPayload(PDO $pdo, string $orderNumber): array
    {
        $stmt = $pdo->prepare(
            'SELECT p.payment_status, p.payment_method, p.provider_status, p.provider_reference, o.total_amount,
                    (SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi WHERE oi.order_id=o.id) item_count
             FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.order_number=? LIMIT 1'
        );
        $stmt->execute([$orderNumber]);
        $row = $stmt->fetch() ?: [];
        return [
            'ok' => true,
            'orderNumber' => $orderNumber,
            'status' => (string)($row['payment_status'] ?? 'pending'),
            'providerStatus' => (string)($row['provider_status'] ?? ''),
            'amount' => (float)($row['total_amount'] ?? 0),
            'method' => (string)($row['payment_method'] ?? ''),
            'itemCount' => (int)($row['item_count'] ?? 0),
        ];
    }

    private static function orderPayment(PDO $pdo, string $orderNumber, array $actor): array
    {
        $stmt = $pdo->prepare(
            'SELECT o.id AS order_id, o.order_number, o.total_amount, o.fulfillment, o.customer_id, o.cashier_id, o.channel,
                    p.id AS payment_id, p.payment_method, p.payment_status, p.payment_provider,
                    p.provider_reference, p.transaction_reference
             FROM orders o JOIN payments p ON p.order_id=o.id
             WHERE o.order_number=? LIMIT 1'
        );
        $stmt->execute([$orderNumber]);
        $row = $stmt->fetch();
        $ownsOnlineOrder = $row && $row['channel'] === 'online' && (int)$row['customer_id'] === (int)$actor['id'] && ($actor['role'] ?? '') === 'customer';
        $ownsPosOrder = $row && $row['channel'] === 'pos' && (int)$row['cashier_id'] === (int)$actor['id'] && in_array($actor['role'] ?? '', ['admin', 'cashier'], true);
        if (!$row || (!$ownsOnlineOrder && !$ownsPosOrder)) fail(404, 'Order not found.');
        return $row;
    }

    private static function retrieveSession(string $sessionId, array $config): array
    {
        if (!preg_match('/^cs_[A-Za-z0-9]+$/', $sessionId)) return [];
        $response = self::request('GET', self::GCASH_RETRIEVE_URL . rawurlencode($sessionId), null, null, $config);
        return is_array($response) ? $response : [];
    }

    private static function sessionPaid(array $attributes): bool
    {
        if (($attributes['status'] ?? '') === 'paid' || (int)($attributes['amount_paid'] ?? 0) > 0) return true;
        foreach (($attributes['payments'] ?? []) as $payment) {
            if (is_array($payment) && ($payment['status'] ?? '') === 'paid') return true;
        }
        return false;
    }

    private static function sessionFailed(array $attributes): bool
    {
        foreach (($attributes['payments'] ?? []) as $payment) {
            if (is_array($payment) && in_array(($payment['status'] ?? ''), ['failed', 'cancelled'], true)) return true;
        }
        return false;
    }

    private static function sessionPaidAmount(array $attributes): int
    {
        foreach (($attributes['payments'] ?? []) as $payment) {
            if (is_array($payment) && ($payment['status'] ?? '') === 'paid') {
                return (int)($payment['amount'] ?? $payment['amount_charged'] ?? $attributes['amount_paid'] ?? 0);
            }
        }
        return (int)($attributes['amount_paid'] ?? $attributes['amount_total'] ?? 0);
    }

    private static function paidPaymentId(array $attributes): string
    {
        foreach (($attributes['payments'] ?? []) as $payment) {
            if (is_array($payment) && ($payment['status'] ?? '') === 'paid') {
                return (string)($payment['payment_id'] ?? '');
            }
        }
        return '';
    }

    private static function request(
        string $method,
        string $url,
        ?array $body,
        ?string $idempotencyKey,
        array $config
    ): array {
        if (!$config['enabled']) fail(503, 'Online payments are not configured for this store.');
        $headers = ['Accept: application/json', 'Content-Type: application/json'];
        if ($idempotencyKey !== null) $headers[] = 'Idempotency-Key: ' . $idempotencyKey;
        $options = [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPAUTH => CURLAUTH_BASIC,
            CURLOPT_USERPWD => $config['secretKey'] . ':',
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CONNECTTIMEOUT => (int)$config['connectTimeout'],
            CURLOPT_TIMEOUT => (int)$config['timeout'],
        ];
        if ($body !== null) $options[CURLOPT_POSTFIELDS] = (string)json_encode($body, JSON_UNESCAPED_UNICODE);
        $curl = curl_init($url);
        if ($curl === false) fail(502, 'The payment provider is unavailable. Please try again.');
        curl_setopt_array($curl, $options);
        $raw = curl_exec($curl);
        $status = (int)curl_getinfo($curl, CURLINFO_HTTP_CODE);
        $error = curl_error($curl);
        curl_close($curl);
        if ($raw === false || $error !== '') {
            error_log('PayMongo request failed: ' . $error);
            fail(502, 'The payment provider is unavailable. Please try again.');
        }
        $decoded = json_decode((string)$raw, true);
        if (!is_array($decoded)) $decoded = [];
        if ($status < 200 || $status >= 300) {
            $message = (string)($decoded['errors'][0]['detail'] ?? 'The payment provider rejected this request.');
            error_log('PayMongo HTTP ' . $status . ': ' . $message);
            fail(502, 'The payment provider rejected this request. Your order is saved as pending; please contact the store.');
        }
        return $decoded;
    }

    private static function config(bool $requireEnabled = true): array
    {
        if (self::$cachedConfig === null) {
            /** @var array $config */
            self::$cachedConfig = require __DIR__ . '/../config/payment_config.php';
        }
        $config = self::$cachedConfig;
        if ($requireEnabled && !$config['enabled']) {
            fail(503, 'Online payments are not configured yet. Ask the store administrator to add PayMongo credentials.');
        }
        return $config;
    }
}
