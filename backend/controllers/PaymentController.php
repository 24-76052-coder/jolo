<?php
declare(strict_types=1);

/**
 * Payment records and PayMongo GCash checkout sessions.
 */

final class PaymentController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
         require_user(['admin']); respond(['payments'=>PaymentModel::rows($pdo)]);
    }

    public static function gcashConfig(array $ctx): void
    {
        respond(['payment' => PaymentService::publicConfig()]);
    }

    public static function config(array $ctx): void
    {
        respond(['payment' => PaymentService::publicConfig()]);
    }

    public static function startGcash(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['customer']);
        $orderNumber = trim((string)($input['orderNumber'] ?? ''));
        if (!preg_match('/^#[A-Za-z0-9-]{6,40}$/', $orderNumber)) fail(422, 'Choose a valid order to pay for.');
        respond(PaymentService::startGcash($pdo, $orderNumber, $user));
    }

    public static function start(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin', 'customer']);
        $orderNumber = trim((string)($input['orderNumber'] ?? ''));
        $method = trim((string)($input['method'] ?? ''));
        if (!preg_match('/^#[A-Za-z0-9-]{6,40}$/', $orderNumber)) fail(422, 'Choose a valid order to pay for.');
        respond(PaymentService::startOnline($pdo, $orderNumber, $user, $method));
    }

    public static function gcashStatus(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user = require_user(['customer']);
        $orderNumber = trim((string)($_GET['order'] ?? $input['orderNumber'] ?? ''));
        if (!preg_match('/^#[A-Za-z0-9-]{6,40}$/', $orderNumber)) fail(422, 'Choose a valid order to check.');
        respond(PaymentService::status($pdo, $orderNumber, $user));
    }

    public static function status(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user = require_user(['admin', 'customer']);
        $orderNumber = trim((string)($_GET['order'] ?? $input['orderNumber'] ?? ''));
        if (!preg_match('/^#[A-Za-z0-9-]{6,40}$/', $orderNumber)) fail(422, 'Choose a valid order to check.');
        respond(PaymentService::status($pdo, $orderNumber, $user));
    }

    /** Record a manual Cash, Card, GCash, or Maya payment. */
    public static function record(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $orderNumber = self::orderNumber($input);
        respond(PaymentService::recordManual($pdo, $orderNumber, $user, $input));
    }

    /** Verify a pending online payment against its PayMongo session. */
    public static function verify(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $orderNumber = self::orderNumber($input);
        respond(PaymentService::verify($pdo, $orderNumber, $user));
    }

    /** Record a refund for a paid payment. */
    public static function refund(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $orderNumber = self::orderNumber($input);
        respond(PaymentService::refund(
            $pdo,
            $orderNumber,
            $user,
            (string)($input['reason'] ?? ''),
            (string)($input['reference'] ?? '')
        ));
    }

    private static function orderNumber(array $input): string
    {
        $orderNumber = trim((string)($input['orderNumber'] ?? ''));
        if (!preg_match('/^#[A-Za-z0-9-]{6,40}$/', $orderNumber)) fail(422, 'Choose a valid order.');
        return $orderNumber;
    }

    /** PayMongo webhook: signature is verified before the payload is trusted. */
    public static function gcashWebhook(array $ctx): void
    {
        $raw = raw_request_body();
        if ($raw === '' || !PaymentService::verifyWebhook($raw)) {
            json_response(400, ['error' => 'Invalid webhook signature.']);
        }
        $handled = PaymentService::handleWebhook($raw);
        respond(['ok' => true, 'handled' => $handled]);
    }
}
