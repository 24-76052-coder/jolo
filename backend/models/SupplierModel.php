<?php
declare(strict_types=1);

final class SupplierModel
{
    /** One row per received product line, rebuilt from stock_in.items_json. */
    public static function stockInRows(PDO $pdo): array
    {
        $products = [];
        foreach ($pdo->query('SELECT id,product_code,name FROM products') as $row) {
            $products[(int)$row['id']] = $row;
        }

        $sql = "SELECT s.id,s.reference,s.supplier_id,sup.name supplier,s.received_by,u.full_name receivedBy,
                       s.received_at,s.notes,s.total_cost,s.items_json
                FROM stock_in s
                LEFT JOIN suppliers sup ON sup.id=s.supplier_id
                JOIN users u ON u.id=s.received_by
                ORDER BY s.id DESC";

        $result = [];
        foreach ($pdo->query($sql) as $header) {
            $items = json_decode((string)($header['items_json'] ?? ''), true);
            if (!is_array($items)) continue;
            foreach ($items as $item) {
                if (!is_array($item)) continue;
                $productId = (int)($item['product_id'] ?? 0);
                $product = $products[$productId] ?? null;
                if (!$product) continue;
                $result[] = [
                    'id' => (string)$header['id'], 'reference' => $header['reference'],
                    'supplierId' => $header['supplier_id'] ? (string)$header['supplier_id'] : null,
                    'supplier' => $header['supplier'] ?? 'Unspecified', 'receivedBy' => $header['receivedBy'],
                    'receivedAt' => $header['received_at'], 'notes' => $header['notes'] ?? '',
                    'totalCost' => (float)$header['total_cost'],
                    'productId' => (string)$productId, 'productCode' => $product['product_code'],
                    'product' => $product['name'],
                    'quantity' => (int)($item['quantity'] ?? 0),
                    'costPerUnit' => (float)($item['cost_per_unit'] ?? 0),
                    'lineTotal' => (float)($item['line_total'] ?? 0),
                ];
            }
        }
        return $result;
    }
}
