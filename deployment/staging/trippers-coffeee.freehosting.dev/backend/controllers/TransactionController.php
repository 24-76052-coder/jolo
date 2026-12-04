<?php
declare(strict_types=1);

/**
 * Transaction history across orders and payments.
 */

final class TransactionController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_user(['admin']);
                $rows=$pdo->query("SELECT o.*,p.payment_method,p.payment_status,p.amount_paid,p.change_amount,u.full_name cashier FROM orders o LEFT JOIN payments p ON p.order_id=o.id LEFT JOIN users u ON u.id=o.cashier_id ORDER BY o.id DESC")->fetchAll();
                $transactions=array_map(static function(array $r): array {
                    return [
                        'id'=>(string)$r['id'],'orderNumber'=>$r['order_number'],'customer'=>$r['customer_name'],
                        'customerEmail'=>$r['customer_email'] ?? '','channel'=>$r['channel'],'method'=>$r['payment_method'] ?? '',
                        'paymentStatus'=>$r['payment_status'] ?? 'pending','status'=>$r['order_status'],'cashier'=>$r['cashier'] ?? '',
                        'cashierId'=>$r['cashier_id'] ? (string)$r['cashier_id'] : null,'total'=>(float)$r['total_amount'],
                        'amountPaid'=>(float)($r['amount_paid'] ?? 0),'change'=>(float)($r['change_amount'] ?? 0),
                        'createdAt'=>$r['created_at'],'refunded'=>$r['payment_status']==='refunded',
                    ];
                },$rows);
                respond(['transactions'=>$transactions]);
    }
}
