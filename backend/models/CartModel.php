<?php
declare(strict_types=1);

/** Shopping carts are stored as a JSON array on the user row (one cart per user). */
final class CartModel
{
    /** Read and normalize stored cart lines. $lock must be used inside a transaction. */
    public static function readLines(PDO $pdo, int $userId, bool $lock = false): array
    {
        $stmt = $pdo->prepare('SELECT cart_json FROM users WHERE id=?' . ($lock ? ' FOR UPDATE' : ''));
        $stmt->execute([$userId]);
        $raw = $stmt->fetchColumn();
        $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : [];
        if (!is_array($decoded)) return [];

        $lines = [];
        foreach ($decoded as $line) {
            if (!is_array($line)) continue;
            $options = $line['options'] ?? [];
            if (is_string($options)) $options = json_decode($options, true);
            if (!is_array($options)) $options = [];
            ksort($options);
            $optionsJson = (string)json_encode($options, JSON_UNESCAPED_UNICODE);
            $lines[] = [
                'product_id' => (int)($line['product_id'] ?? 0),
                'quantity' => (int)($line['quantity'] ?? 1),
                'options' => $options,
                'options_json' => $optionsJson,
                'variant_hash' => (string)($line['variant_hash'] ?? hash('sha256', $optionsJson)),
                'notes' => (string)($line['notes'] ?? ''),
            ];
        }
        return $lines;
    }

    public static function writeLines(PDO $pdo, int $userId, array $lines): void
    {
        $stored = array_map(static fn(array $line): array => [
            'product_id' => (int)$line['product_id'],
            'quantity' => (int)$line['quantity'],
            'options' => $line['options'],
            'variant_hash' => (string)$line['variant_hash'],
            'notes' => (string)$line['notes'],
        ], $lines);
        $json = json_encode(array_values($stored), JSON_UNESCAPED_UNICODE);
        if (!is_string($json)) fail(422, 'The cart could not be saved. Please try again.');
        $pdo->prepare('UPDATE users SET cart_json=? WHERE id=?')->execute([$json, $userId]);
    }

    public static function state(PDO $pdo, int $userId): array
    {
        $lines = self::readLines($pdo, $userId);
        if (!$lines) return [];
        $products = [];
        foreach ($pdo->query('SELECT id,product_code,name,price,image_path FROM products') as $row) {
            $products[(int)$row['id']] = $row;
        }
        $state = [];
        foreach ($lines as $line) {
            $product = $products[$line['product_id']] ?? null;
            if (!$product) continue;
            $code = (string)$product['product_code'];
            $state[] = [
                'id' => $code,
                'productId' => $code,
                'name' => (string)$product['name'],
                'price' => (float)$product['price'],
                'image' => (string)($product['image_path'] ?? ''),
                'quantity' => $line['quantity'],
                'options' => $line['options'],
                'options_json' => $line['options_json'],
                'notes' => $line['notes'],
            ];
        }
        return $state;
    }

    public static function save(PDO $pdo, int $customerId, array $items): void
    {
        if (count($items) > 100) fail(422, 'The cart contains too many line items.');
        $pdo->beginTransaction();
        try {
            $findProduct = $pdo->prepare("SELECT id FROM products WHERE product_code=? AND product_status='active' AND availability=1");
            $lines = [];
            $seen = [];
            foreach ($items as $item) {
                $code = (string)($item['productId'] ?? $item['id'] ?? '');
                $qty = max(1, min(99, (int)($item['quantity'] ?? 1)));
                $findProduct->execute([$code]);
                $productId = $findProduct->fetchColumn();
                if (!$productId) continue;
                $options = is_array($item['options'] ?? null) ? $item['options'] : [];
                ksort($options);
                $optionsJson = (string)json_encode($options, JSON_UNESCAPED_UNICODE);
                $variantHash = hash('sha256', $optionsJson);
                $dedupeKey = (int)$productId . ':' . $variantHash;
                if (isset($seen[$dedupeKey])) continue;
                $seen[$dedupeKey] = true;
                $lines[] = [
                    'product_id' => (int)$productId,
                    'quantity' => $qty,
                    'options' => $options,
                    'variant_hash' => $variantHash,
                    'notes' => mb_substr((string)($item['notes'] ?? ''), 0, 500),
                ];
            }
            self::writeLines($pdo, $customerId, $lines);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $error;
        }
    }
}
