<?php
declare(strict_types=1);

/**
 * Aggregated state payload used by storefront and staff sync.
 */

final class StateModel
{
    public static function snapshot(PDO $pdo, array $user): array
    {
        $settings = SettingsModel::store($pdo);
        $public = [
            'trippersProducts' => CatalogModel::productsForApi($pdo, $user['role'] === 'admin'),
            'trippersAdminInventory' => CatalogModel::inventoryMap($pdo), 'trippersProductStatus' => CatalogModel::statusMap($pdo),
            'trippersOrders' => OrderModel::rows($pdo, $user),
            'trippersSettings' => ['currency'=>'PHP','taxRate'=>(float)($settings['taxRate'] ?? 0.08),'deliveryFee'=>(float)($settings['deliveryFee'] ?? 60),'storeName'=>$settings['storeName'] ?? 'Trippers Coffee'],
        ];
        if ($user['role'] === 'admin') {
            $public['trippersAttendance'] = $pdo->query("SELECT CAST(a.id AS CHAR) id, CAST(a.cashier_id AS CHAR) userId, u.full_name userName, u.role, a.shift_date date, a.time_in timeIn, a.time_out timeOut, a.status FROM attendance a JOIN users u ON u.id=a.cashier_id ORDER BY a.shift_date DESC, a.id DESC")->fetchAll();
            $public['trippersInventoryHistory'] = $pdo->query("SELECT CAST(t.id AS CHAR) id, p.product_code productId, t.quantity_change quantity, t.transaction_type type, t.notes note, CAST(t.user_id AS CHAR) userId, u.full_name userName, CASE WHEN u.role IN ('admin','cashier') THEN u.full_name WHEN u.role='customer' THEN 'Online order' ELSE 'System' END employeeName, t.created_at createdAt FROM inventory_transactions t JOIN products p ON p.id=t.product_id LEFT JOIN users u ON u.id=t.user_id ORDER BY t.id DESC LIMIT 500")->fetchAll();
        } elseif ($user['role'] === 'cashier') {
            $stmt = $pdo->prepare("SELECT CAST(a.id AS CHAR) id, CAST(a.cashier_id AS CHAR) userId, u.full_name userName, u.role, a.shift_date date, a.time_in timeIn, a.time_out timeOut, a.status FROM attendance a JOIN users u ON u.id=a.cashier_id WHERE a.cashier_id=? ORDER BY a.shift_date DESC");
            $stmt->execute([$user['id']]); $public['trippersAttendance'] = $stmt->fetchAll(); $public['trippersInventoryHistory'] = [];
        } else {
            $cartLines = CartService::lines($pdo, (int)$user['id']);
            $public = [
                'trippersCart'=>$cartLines,
                'trippersCartSummary'=>CartService::summary($pdo, (int)$user['id'], 'Pickup', $cartLines),
                'trippersOrders'=>$public['trippersOrders'],
                'trippersCustomerName'=>$user['full_name'],
                'trippersSettings'=>array_merge($public['trippersSettings'], array_intersect_key($settings, array_flip(['supportEmail','phone','address'])))
            ];
        }
        return $public;
    }
}
