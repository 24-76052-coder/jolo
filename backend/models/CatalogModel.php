<?php
declare(strict_types=1);

final class CatalogModel
{
    /**
     * The deployed XAMPP database can use either the original stock columns on
     * products or the normalized inventory table. Keep reads compatible with
     * both layouts so catalog, session bootstrap, and dashboard still load.
     */
    private static function stockSource(PDO $pdo): array
    {
        static $cache = [];
        $schema = (string)$pdo->query('SELECT DATABASE()')->fetchColumn();
        if (isset($cache[$schema])) return $cache[$schema];

        $stmt = $pdo->prepare("SELECT TABLE_NAME,COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND ((TABLE_NAME='inventory' AND COLUMN_NAME IN ('quantity','low_stock_threshold')) OR (TABLE_NAME='products' AND COLUMN_NAME IN ('stock_quantity','low_stock_threshold')))");
        $stmt->execute([$schema]);
        $columns = [];
        foreach ($stmt->fetchAll() as $row) $columns[$row['TABLE_NAME']][$row['COLUMN_NAME']] = true;

        if (isset($columns['inventory']['quantity'])) {
            return $cache[$schema] = [
                'join' => ' LEFT JOIN inventory i ON i.product_id=p.id',
                'quantity' => 'COALESCE(i.quantity,0)',
                'threshold' => isset($columns['inventory']['low_stock_threshold']) ? 'COALESCE(i.low_stock_threshold,5)' : '5',
            ];
        }
        if (isset($columns['products']['stock_quantity'])) {
            return $cache[$schema] = [
                'join' => '',
                'quantity' => 'COALESCE(p.stock_quantity,0)',
                'threshold' => isset($columns['products']['low_stock_threshold']) ? 'COALESCE(p.low_stock_threshold,5)' : '5',
            ];
        }
        return $cache[$schema] = ['join' => '', 'quantity' => '0', 'threshold' => '5'];
    }

    public static function categoryId(PDO $pdo, string $name): int
    {
        $slug = strtolower(trim((string)preg_replace('/[^a-z0-9]+/i', '-', $name), '-'));
        $stmt = $pdo->prepare('SELECT id FROM categories WHERE name = ? OR slug = ? LIMIT 1');
        $stmt->execute([$name, $slug]);
        $id = $stmt->fetchColumn();
        if ($id) return (int)$id;
        $stmt = $pdo->prepare('INSERT INTO categories (name, slug) VALUES (?, ?)');
        $stmt->execute([$name, $slug]);
        return (int)$pdo->lastInsertId();
    }

    public static function productsForApi(PDO $pdo, bool $includeArchived = false): array
    {
        $stock = self::stockSource($pdo);
        $sql = 'SELECT p.product_code AS id, p.name, p.size, c.name AS category, p.description, p.price, p.cost, p.image_path AS image, p.availability, p.product_status AS status, p.featured, p.best_seller AS bestSeller, p.badge, p.emoji, p.included_items, p.options_json, ' . $stock['quantity'] . ' AS stock, ' . $stock['threshold'] . ' AS lowStockThreshold FROM products p JOIN categories c ON c.id=p.category_id' . $stock['join'];
        if ($includeArchived) $sql .= ' WHERE c.is_active=1';
        else $sql .= " WHERE p.product_status='active' AND c.is_active=1";
        $sql .= ' ORDER BY p.id';
        $rows = $pdo->query($sql)->fetchAll();
        return array_map(static function (array $row) use ($includeArchived): array {
            $row['price'] = (float)$row['price'];
            if ($includeArchived) $row['cost'] = (float)$row['cost'];
            else unset($row['cost']);
            $row['stock'] = (int)($row['stock'] ?? 0); $row['lowStockThreshold'] = (int)($row['lowStockThreshold'] ?? 5);
            $row['featured'] = (bool)$row['featured']; $row['bestSeller'] = (bool)$row['bestSeller'];
            $row['available'] = (bool)$row['availability'] && $row['status'] === 'active' && $row['stock'] > 0;
            $row['enabled'] = (bool)$row['availability'];
            $row['options'] = $row['options_json'] ? json_decode((string)$row['options_json'], true) : [];
            if (!is_array($row['options'])) $row['options'] = [];
            $row['emoji'] = (string)($row['emoji'] ?? '') ?: '☕';
            $row['comboItems'] = $row['included_items'] ? json_decode((string)$row['included_items'], true) : [];
            if (!is_array($row['comboItems'])) $row['comboItems'] = [];
            unset($row['availability'], $row['options_json'], $row['included_items']);
            return $row;
        }, $rows);
    }

    public static function inventoryMap(PDO $pdo): array
    {
        $result = [];
        $stock = self::stockSource($pdo);
        foreach ($pdo->query('SELECT p.product_code, ' . $stock['quantity'] . ' AS quantity FROM products p' . $stock['join']) as $row) $result[$row['product_code']] = (int)$row['quantity'];
        return $result;
    }

    public static function lowStockCount(PDO $pdo): int
    {
        $stock = self::stockSource($pdo);
        $sql = "SELECT COUNT(*) FROM products p" . $stock['join'] . " WHERE p.product_status='active' AND " . $stock['quantity'] . '<=' . $stock['threshold'];
        return (int)$pdo->query($sql)->fetchColumn();
    }

    public static function lowStockRows(PDO $pdo, int $limit = 8): array
    {
        $stock = self::stockSource($pdo);
        $limit = max(1, min(100, $limit));
        $sql = "SELECT p.product_code id,p.name," . $stock['quantity'] . ' AS quantity,' . $stock['threshold'] . ' AS threshold FROM products p' . $stock['join'] . " WHERE p.product_status='active' AND " . $stock['quantity'] . '<=' . $stock['threshold'] . ' ORDER BY ' . $stock['quantity'] . ' ASC LIMIT ' . $limit;
        return $pdo->query($sql)->fetchAll();
    }

    public static function statusMap(PDO $pdo): array
    {
        $result = [];
        foreach ($pdo->query('SELECT product_code, product_status FROM products') as $row) $result[$row['product_code']] = ucfirst($row['product_status']);
        return $result;
    }
}
