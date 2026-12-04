<?php
declare(strict_types=1);

/**
 * Payment queries for orders, refunds, and reports.
 */

final class PaymentModel
{
    public static function rows(PDO $pdo): array
    {
        $sql = "SELECT p.id,p.order_id,o.order_number,o.customer_name,o.order_status,o.channel,o.total_amount,
                       o.cashier_id,u.full_name cashier,p.payment_method,p.payment_provider,p.provider_status,
                       p.provider_reference,p.transaction_reference,p.metadata_json,p.amount_paid,p.change_amount,
                       p.payment_status,p.paid_at,p.created_at
                FROM payments p
                JOIN orders o ON o.id=p.order_id
                LEFT JOIN users u ON u.id=o.cashier_id
                ORDER BY p.id DESC";
        return array_map(static function (array $row): array {
            $metadata = [];
            if (!empty($row['metadata_json'])) {
                $decoded = json_decode((string)$row['metadata_json'], true);
                if (is_array($decoded)) $metadata = $decoded;
            }
            return [
                'id' => (string)$row['id'],
                'orderId' => (string)$row['order_id'],
                'orderNumber' => $row['order_number'],
                'orderStatus' => $row['order_status'],
                'channel' => $row['channel'],
                'total' => (float)$row['total_amount'],
                'customer' => $row['customer_name'],
                'cashier' => $row['cashier'] ?? '',
                'cashierId' => $row['cashier_id'] ? (string)$row['cashier_id'] : null,
                'method' => $row['payment_method'],
                'provider' => $row['payment_provider'] ?? '',
                'providerStatus' => $row['provider_status'] ?? '',
                'providerReference' => $row['provider_reference'] ?? '',
                'reference' => $row['transaction_reference'] ?? '',
                'amount' => (float)$row['amount_paid'],
                'change' => (float)$row['change_amount'],
                'status' => $row['payment_status'],
                'refundReason' => (string)($metadata['refund_reason'] ?? ''),
                'refundReference' => (string)($metadata['refund_reference'] ?? ''),
                'refundedAt' => (string)($metadata['refunded_at'] ?? ''),
                'paidAt' => $row['paid_at'] ?? '',
                'createdAt' => $row['created_at'],
            ];
        }, $pdo->query($sql)->fetchAll());
    }
}
