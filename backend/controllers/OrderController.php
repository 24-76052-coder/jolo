<?php
declare(strict_types=1);

/**
 * Order creation, listing, status changes, and status history.
 */

final class OrderController
{
    public static function create(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin', 'customer']);
        $result = OrderService::create($pdo, $input, $user);
        respond($result, $result['duplicate'] ? 200 : 201);
    }

    public static function updateStatus(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $number = $match[1];
        $next = (string)($input['status'] ?? '');
        $flow = ['New', 'Confirmed', 'Preparing', 'Ready for Pickup', 'Out for Delivery', 'Delivered', 'Completed', 'Cancelled'];
        if (!in_array($next, $flow, true)) fail(422, 'Unknown order status.');

        // Lock the order before deciding whether the transition is allowed.
        // Concurrent PATCHes must see each other's committed status.
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT id,order_status,channel FROM orders WHERE order_number=? FOR UPDATE');
            $stmt->execute([$number]);
            $order = $stmt->fetch();
            if (!$order) fail(404, 'Order not found.');
            $old = (string)$order['order_status'];

            if ($old === 'New' && $order['channel'] === 'online' && in_array($next, ['Confirmed', 'Cancelled'], true) && empty($input['reviewed'])) {
                fail(409, 'Review the customer, contact details, items, and fulfillment before accepting or rejecting this online order.');
            }

            if ($old === $next) {
                $pdo->commit();
                respond([
                    'order' => ['id' => $number, 'status' => $next],
                    'version' => (int)(setting('data_version', ['value' => 1])['value'] ?? 1),
                ]);
            }

            $terminal = ['Delivered', 'Completed', 'Cancelled'];
            if (in_array($old, $terminal, true)) fail(409, 'This order can no longer be changed.');

            // Cancelling an open order is allowed from the order screens; only
            // forward progression is enforced for the other status changes.
            if ($next !== 'Cancelled') {
                $oldIndex = array_search($old, $flow, true);
                $newIndex = array_search($next, $flow, true);
                if ($newIndex < $oldIndex) fail(409, 'Order status cannot move backwards.');
            }

            $note = mb_substr(trim((string)($input['note'] ?? '')), 0, 500);
            if ($old === 'New' && $order['channel'] === 'online' && $next === 'Cancelled') {
                $items = $pdo->prepare('SELECT product_id,quantity FROM order_items WHERE order_id=?');
                $items->execute([(int)$order['id']]);
                $product = $pdo->prepare('SELECT stock_quantity FROM products WHERE id=? FOR UPDATE');
                $restore = $pdo->prepare('UPDATE products SET stock_quantity=? WHERE id=?');
                $movement = $pdo->prepare("INSERT INTO inventory_transactions (product_id,user_id,order_id,transaction_type,quantity_change,previous_stock,new_stock,notes) VALUES (?,?,?,'return',?,?,?,?)");
                foreach ($items->fetchAll() as $item) {
                    $product->execute([(int)$item['product_id']]);
                    $previous = $product->fetchColumn();
                    if ($previous === false) continue;
                    $previous = (int)$previous;
                    $quantity = (int)$item['quantity'];
                    $nextStock = $previous + $quantity;
                    $restore->execute([$nextStock, (int)$item['product_id']]);
                    $movement->execute([(int)$item['product_id'], (int)$user['id'], (int)$order['id'], $quantity, $previous, $nextStock, 'Restocked after rejecting pending online order ' . $number]);
                }
            }
            $pdo->prepare('UPDATE orders SET order_status=? WHERE id=?')->execute([$next, $order['id']]);
            audit($user, 'order.status_changed', $number, $note ?: ($old . ' -> ' . $next), 'order', (int)$order['id'], $old, $next);
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }

        if (in_array($next, ['Delivered','Completed'], true)) {
            $paid = $pdo->prepare("SELECT o.id,o.customer_id,o.channel FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.order_number=? AND p.payment_status='paid' AND o.channel='online'");
            $paid->execute([$number]);
            if ($completedOrder = $paid->fetch()) WebsiteAnalyticsService::completedOrder($pdo,(int)$completedOrder['id'],$completedOrder['customer_id'] ? (int)$completedOrder['customer_id'] : null);
        }
        $version = bump_version();
        respond(['order' => ['id' => $number, 'status' => $next], 'version' => $version]);
    }

    public static function history(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $stmt = $pdo->prepare("SELECT a.id,a.old_value oldStatus,a.new_value newStatus,a.details note,a.created_at at,u.full_name changedBy FROM audit_logs a JOIN orders o ON o.id=a.entity_id LEFT JOIN users u ON u.id=a.user_id WHERE a.action='order.status_changed' AND a.entity_type='order' AND o.order_number=? ORDER BY a.id DESC");
        $stmt->execute([$match[1]]);
        respond(['history' => $stmt->fetchAll()]);
    }
}
