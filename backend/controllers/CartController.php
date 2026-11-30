<?php
declare(strict_types=1);

/**
 * Cart endpoints: read, add, update, remove, and buy-now summary.
 */

final class CartController
{
    public static function buy(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['customer']);
        $requestId = trim((string)($input['requestId'] ?? ''));
        $first = CartService::beginRequest($requestId);
        if (!$first) {
            respond(['ok' => true, 'duplicate' => true] + CartService::response($pdo, (int)$user['id'], self::fulfillment($input)));
        }
        $result = CartService::add($pdo, (int)$user['id'], $input);
        audit($user, 'cart.buy', trim((string)($input['productId'] ?? $input['id'] ?? '')), 'Buy-now item added to cart');
        respond(['ok' => true, 'duplicate' => false] + $result);
    }

    public static function add(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['customer']);
        $requestId = trim((string)($input['requestId'] ?? ''));
        $first = CartService::beginRequest($requestId);
        if (!$first) {
            respond(['ok' => true, 'duplicate' => true] + CartService::response($pdo, (int)$user['id'], self::fulfillment($input)));
        }
        $result = CartService::add($pdo, (int)$user['id'], $input);
        audit($user, 'cart.add', trim((string)($input['productId'] ?? $input['id'] ?? '')), 'Cart item added');
        respond(['ok' => true, 'duplicate' => false] + $result);
    }

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['customer']);
        $requestId = trim((string)($input['requestId'] ?? ''));
        $first = CartService::beginRequest($requestId);
        if (!$first) {
            respond(['ok' => true, 'duplicate' => true] + CartService::response($pdo, (int)$user['id'], self::fulfillment($input)));
        }
        $result = CartService::update($pdo, (int)$user['id'], $input);
        audit($user, 'cart.update', trim((string)($input['productId'] ?? $input['id'] ?? '')), 'Cart quantity updated');
        respond(['ok' => true, 'duplicate' => false] + $result);
    }

    public static function remove(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['customer']);
        $requestId = trim((string)($input['requestId'] ?? ''));
        $first = CartService::beginRequest($requestId);
        if (!$first) {
            respond(['ok' => true, 'duplicate' => true] + CartService::response($pdo, (int)$user['id'], self::fulfillment($input)));
        }
        $result = CartService::remove($pdo, (int)$user['id'], $input);
        audit($user, 'cart.remove', trim((string)($input['productId'] ?? $input['id'] ?? '')), 'Cart item removed');
        respond(['ok' => true, 'duplicate' => false] + $result);
    }

    public static function summary(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user = require_user(['customer']);
        $fulfillment = ($_GET['fulfillment'] ?? '') === 'Delivery' ? 'Delivery' : 'Pickup';
        respond(CartService::summary($pdo, (int)$user['id'], $fulfillment));
    }

    private static function fulfillment(array $input): string
    {
        return ($input['fulfillment'] ?? '') === 'Delivery' ? 'Delivery' : 'Pickup';
    }
}
