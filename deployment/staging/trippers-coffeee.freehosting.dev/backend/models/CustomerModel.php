<?php
declare(strict_types=1);

/**
 * Customer queries shared by admin and storefront endpoints.
 */

final class CustomerModel
{
    public static function rows(PDO $pdo): array
    {
        $rows = $pdo->query("SELECT id,full_name,email,phone,avatar,account_status,created_at,last_login_at FROM users WHERE role='customer' ORDER BY id DESC")->fetchAll();
        $statsRows = $pdo->query("SELECT customer_id,COUNT(*) orders,COALESCE(SUM(total_amount),0) spending FROM orders WHERE customer_id IS NOT NULL AND order_status<>'Cancelled' GROUP BY customer_id")->fetchAll();
        $stats = [];
        foreach ($statsRows as $stat) { $stats[(int)$stat['customer_id']] = $stat; }
        return array_map(static function (array $row) use ($stats): array {
            $summary = $stats[(int)$row['id']] ?? ['orders'=>0,'spending'=>0];
            return [
                'id' => (string)$row['id'], 'name' => $row['full_name'], 'email' => $row['email'],
                'phone' => $row['phone'] ?? '', 'avatar' => $row['avatar'] ?? '',
                'status' => ucfirst($row['account_status']), 'createdAt' => $row['created_at'],
                'lastLogin' => $row['last_login_at'] ?? '',
                'orders' => (int)$summary['orders'],
                'spending' => round((float)$summary['spending'], 2),
            ];
        }, $rows);
    }
}
