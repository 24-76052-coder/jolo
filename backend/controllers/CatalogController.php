<?php
declare(strict_types=1);

/**
 * Public catalog response used by the storefront.
 */

final class CatalogController
{
    public static function catalog(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                $categories=$pdo->query('SELECT name,name AS label FROM categories WHERE is_active=1 ORDER BY sort_order,id')->fetchAll();
                $bestSellers=$pdo->query("SELECT p.product_code id,SUM(oi.quantity) quantity FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id WHERE o.order_status IN ('Delivered','Completed') AND p.product_status='active' GROUP BY p.id,p.product_code ORDER BY quantity DESC,p.name ASC LIMIT 6")->fetchAll();
                foreach($bestSellers as &$seller) { $seller['quantity']=(int)$seller['quantity']; } unset($seller);
                respond(['products'=>CatalogModel::productsForApi($pdo),'categories'=>$categories,'bestSellers'=>$bestSellers,'defaults'=>array_merge(['currency'=>'PHP','deliveryFee'=>60,'taxRate'=>.08],SettingsModel::store($pdo)),'storeName'=>SettingsModel::store($pdo)['storeName'] ?? 'Trippers Coffee']);
    }
}
