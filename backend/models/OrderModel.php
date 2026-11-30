<?php
declare(strict_types=1);

/**
 * Order row shaping for API responses.
 */

final class OrderModel
{
    public static function rows(PDO $pdo, ?array $user): array
    {
        if ($user['role'] === 'customer') {
            $stmt = $pdo->prepare('SELECT * FROM orders WHERE customer_id=? ORDER BY created_at DESC'); $stmt->execute([$user['id']]); $orders = $stmt->fetchAll();
        } elseif ($user['role'] === 'cashier') {
            $orders = $pdo->query('SELECT * FROM orders ORDER BY created_at DESC')->fetchAll();
        } else $orders = $pdo->query('SELECT * FROM orders ORDER BY created_at DESC')->fetchAll();
        $orderIds = array_map(static fn(array $order): int => (int)$order['id'], $orders);
        $itemsByOrder = [];
        $paymentsByOrder = [];
        foreach (array_chunk($orderIds, 1000) as $chunk) {
            $placeholders = implode(',', array_fill(0, count($chunk), '?'));
            $itemsStmt = $pdo->prepare(
                "SELECT oi.order_id, p.product_code, oi.product_name, oi.quantity, oi.unit_price, oi.subtotal, oi.options_json, oi.notes
                 FROM order_items oi
                 LEFT JOIN products p ON p.id=oi.product_id
                 WHERE oi.order_id IN ($placeholders)"
            );
            $itemsStmt->execute($chunk);
            foreach ($itemsStmt->fetchAll() as $item) {
                $itemsByOrder[(int)$item['order_id']][] = [
                    'id'=>(string)($item['product_code'] ?? ''),'name'=>$item['product_name'],
                    'quantity'=>(int)$item['quantity'],'price'=>(float)$item['unit_price'],
                    'subtotal'=>(float)$item['subtotal'],
                    'options'=>json_decode((string)($item['options_json'] ?? '{}'),true) ?: [],
                    'notes'=>$item['notes'],
                ];
            }
            $paymentStmt = $pdo->prepare(
                "SELECT order_id, payment_method, amount_paid, change_amount, payment_status
                 FROM payments WHERE order_id IN ($placeholders)"
            );
            $paymentStmt->execute($chunk);
            foreach ($paymentStmt->fetchAll() as $payment) {
                $paymentsByOrder[(int)$payment['order_id']] = $payment;
            }
        }
        return array_map(static function (array $order) use ($itemsByOrder, $paymentsByOrder): array {
            $orderId = (int)$order['id'];
            $items = $itemsByOrder[$orderId] ?? [];
            $payment = $paymentsByOrder[$orderId] ?? [];
            return ['id'=>$order['order_number'],'customerId'=>(string)($order['customer_id'] ?? ''),'customer'=>$order['customer_name'],'customerEmail'=>$order['customer_email'] ?? '',
                'customerPhone'=>$order['customer_phone'] ?? '', 'channel'=>$order['channel'],'items'=>$items,
                'subtotal'=>(float)$order['subtotal'],'tax'=>(float)$order['tax_amount'],'deliveryFee'=>(float)$order['delivery_fee'],
                'total'=>(float)$order['total_amount'],'status'=>$order['order_status'],'createdAt'=>$order['created_at'],
                'placedBy'=>$order['cashier_id'] ? 'Staff' : 'Website customer','cashierId'=>$order['cashier_id'] ? (string)$order['cashier_id'] : null,
                'payment'=>$payment['payment_method'] ?? '', 'paymentStatus'=>$payment['payment_status'] ?? 'pending',
                'amountPaid'=>(float)($payment['amount_paid'] ?? 0),'changeAmount'=>(float)($payment['change_amount'] ?? 0),
                'fulfillment'=>$order['fulfillment'],'address'=>$order['delivery_address'] ?? '', 'note'=>$order['order_note'] ?? ''];
        }, $orders);
    }
}
