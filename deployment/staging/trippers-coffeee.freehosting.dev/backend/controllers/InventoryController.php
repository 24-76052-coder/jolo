<?php
declare(strict_types=1);

/**
 * Stock levels, low-stock reporting, and manual adjustments.
 */

final class InventoryController
{
    public static function adjust(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $code = trim((string)($input['productId'] ?? $input['id'] ?? ''));

        // Lock first, then read: the quantity used for the movement must come
        // from the same transaction that writes the new quantity.
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT p.id,p.name,p.stock_quantity,p.low_stock_threshold FROM products p WHERE p.product_code=? OR CAST(p.id AS CHAR)=? FOR UPDATE');
            $stmt->execute([$code, $code]);
            $product = $stmt->fetch();
            if (!$product) fail(404, 'Product not found in inventory.');

            $type = (string)($input['type'] ?? 'adjustment');
            if (!in_array($type, ['restock', 'adjustment', 'return'], true)) fail(422, 'Choose a valid stock movement type.');
            $reason = mb_substr(trim((string)($input['reason'] ?? '')), 0, 500);
            if ($reason === '') fail(422, 'Enter a reason for this stock adjustment.');
            $quantity = max(0, min(1000000, (int)($input['quantity'] ?? $product['stock_quantity'])));
            $previous = (int)$product['stock_quantity'];
            $delta = $quantity - $previous;
            if ($delta === 0) fail(422, 'Quantity is unchanged; no adjustment was made.');
            if ($delta < 0 && $type !== 'adjustment') fail(422, 'Use an adjustment to remove stock.');

            $pdo->prepare('UPDATE products SET stock_quantity=? WHERE id=?')->execute([$quantity, (int)$product['id']]);
            $pdo->prepare("INSERT INTO inventory_transactions(product_id,user_id,transaction_type,quantity_change,previous_stock,new_stock,notes) VALUES(?,?,?,?,?,?,?)")
                ->execute([(int)$product['id'], $user['id'], $type, $delta, $previous, $quantity, $reason]);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }

        audit($user, 'inventory.adjust', $code, $reason . ' (' . $previous . ' -> ' . $quantity . ')');
        bump_version();
        respond(['ok' => true, 'quantity' => $quantity, 'change' => $delta]);
    }
}
