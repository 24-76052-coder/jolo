<?php
declare(strict_types=1);

/**
 * Payment queries for orders and reports.
 */

final class PaymentModel
{
    public static function rows(PDO $pdo): array
    {
        $sql = "SELECT p.id,p.order_id,o.order_number,o.customer_name,o.cashier_id,u.full_name cashier,p.payment_method,p.amount_paid,p.change_amount,p.payment_status,p.transaction_reference,p.paid_at,p.created_at FROM payments p JOIN orders o ON o.id=p.order_id LEFT JOIN users u ON u.id=o.cashier_id ORDER BY p.id DESC";
        return array_map(static fn(array $row): array => [
            'id' => (string)$row['id'], 'orderId' => (string)$row['order_id'], 'orderNumber' => $row['order_number'],
            'customer' => $row['customer_name'], 'cashier' => $row['cashier'] ?? '', 'cashierId' => $row['cashier_id'] ? (string)$row['cashier_id'] : null,
            'method' => $row['payment_method'], 'amount' => (float)$row['amount_paid'], 'change' => (float)$row['change_amount'],
            'status' => $row['payment_status'], 'reference' => $row['transaction_reference'] ?? '',
            'paidAt' => $row['paid_at'] ?? '', 'createdAt' => $row['created_at'],
        ], $pdo->query($sql)->fetchAll());
    }
}
