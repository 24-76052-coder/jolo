<?php
declare(strict_types=1);

/**
 * Server-side cart operations.
 *
 * Every mutation re-reads the product, price, option definitions, and stock
 * from MySQL. Browser-supplied prices and totals are never accepted.
 */
final class CartService
{
    public static function lines(PDO $pdo, int $userId): array
    {
        $rows = CartModel::state($pdo, $userId);
        if (!$rows) return [];

        $find = $pdo->prepare(
            'SELECT p.id, p.product_code, p.name, p.size, p.description, p.price, p.image_path,
                    p.product_status, p.availability, p.options_json, p.stock_quantity
             FROM products p WHERE p.product_code=? LIMIT 1'
        );
        $lines = [];
        foreach ($rows as $row) {
            $code = (string)($row['id'] ?? '');
            $find->execute([$code]);
            $product = $find->fetch();
            if (!$product) continue;
            $options = is_array($row['options'] ?? null) ? $row['options'] : [];
            ksort($options);
            $unit = self::unitFromProduct($product, $options);
            $quantity = max(1, (int)($row['quantity'] ?? 1));
            $available = $product['product_status'] === 'active'
                && (bool)$product['availability']
                && (int)($product['stock_quantity'] ?? 0) >= $quantity;
            $lines[] = [
                'key' => self::lineKey($code, $options),
                'productId' => $code,
                'id' => $code,
                'name' => (string)$product['name'],
                'size' => (string)($product['size'] ?? ''),
                'description' => (string)($product['description'] ?? ''),
                'image' => (string)($product['image_path'] ?? ''),
                'price' => $unit,
                'unitPrice' => $unit,
                'quantity' => $quantity,
                'subtotal' => round($unit * $quantity, 2),
                'options' => $options,
                'notes' => (string)($row['notes'] ?? ''),
                'stock' => (int)($product['stock_quantity'] ?? 0),
                'available' => $available,
            ];
        }
        return $lines;
    }

    public static function summary(PDO $pdo, int $userId, string $fulfillment = 'Pickup', ?array $lines = null): array
    {
        $lines ??= self::lines($pdo, $userId);
        $subtotal = 0.0;
        $totalQuantity = 0;
        foreach ($lines as $line) {
            $subtotal += (float)($line['subtotal'] ?? 0);
            $totalQuantity += max(0, (int)($line['quantity'] ?? 0));
        }
        $subtotal = round($subtotal, 2);
        $store = SettingsModel::store($pdo);
        $taxRate = max(0.0, min(1.0, (float)($store['taxRate'] ?? 0)));
        $tax = round($subtotal * $taxRate, 2);
        $deliveryFee = $fulfillment === 'Delivery' ? max(0.0, (float)($store['deliveryFee'] ?? 0)) : 0.0;
        // Checkout currently has no discount redemption, so this is explicitly zero.
        $discount = 0.0;
        return [
            'distinctProducts' => count($lines),
            'totalQuantity' => $totalQuantity,
            'subtotal' => $subtotal,
            'tax' => $tax,
            'taxRate' => $taxRate,
            'deliveryFee' => $deliveryFee,
            'discount' => $discount,
            'total' => round($subtotal + $tax + $deliveryFee - $discount, 2),
            'currency' => 'PHP',
        ];
    }

    public static function response(PDO $pdo, int $userId, string $fulfillment = 'Pickup'): array
    {
        $lines = self::lines($pdo, $userId);
        return [
            'cart' => $lines,
            'summary' => self::summary($pdo, $userId, $fulfillment, $lines),
        ];
    }

    /** Add or merge one server-validated line. */
    public static function add(PDO $pdo, int $userId, array $input): array
    {
        $fulfillment = ($input['fulfillment'] ?? '') === 'Delivery' ? 'Delivery' : 'Pickup';
        $pdo->beginTransaction();
        try {
            $line = self::validateLine($pdo, $input, true);
            $lines = CartModel::readLines($pdo, $userId, true);
            $index = self::findLine($lines, $line['productDbId'], $line['variantHash']);
            $nextQuantity = $index === null ? $line['quantity'] : $lines[$index]['quantity'] + $line['quantity'];
            $stock = (int)($line['stock'] ?? 0);
            if ($nextQuantity > 99) fail(422, 'The maximum quantity for one product option is 99.');
            if ($stock < $nextQuantity) fail(409, $line['name'] . ' does not have enough stock available.');
            if ($index === null) {
                $lines[] = [
                    'product_id' => $line['productDbId'], 'quantity' => $nextQuantity,
                    'options' => $line['options'], 'variant_hash' => $line['variantHash'], 'notes' => $line['notes'],
                ];
            } else {
                $lines[$index]['quantity'] = $nextQuantity;
            }
            CartModel::writeLines($pdo, $userId, $lines);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $error;
        }
        return self::response($pdo, $userId, $fulfillment);
    }

    /** Replace the quantity of one exact product/option variant. */
    public static function update(PDO $pdo, int $userId, array $input): array
    {
        $fulfillment = ($input['fulfillment'] ?? '') === 'Delivery' ? 'Delivery' : 'Pickup';
        $quantity = (int)($input['quantity'] ?? 0);
        if ($quantity < 0 || $quantity > 99) fail(422, 'Choose a quantity between 0 and 99.');
        $pdo->beginTransaction();
        try {
            $line = self::validateLine($pdo, $input, true, $quantity === 0);
            $lines = CartModel::readLines($pdo, $userId, true);
            $index = self::findLine($lines, $line['productDbId'], $line['variantHash']);
            if ($index === null) fail(404, 'That cart item was not found. Refresh and try again.');
            if ($quantity === 0) {
                array_splice($lines, $index, 1);
            } else {
                if ((int)($line['stock'] ?? 0) < $quantity) {
                    fail(409, $line['name'] . ' does not have enough stock available.');
                }
                $lines[$index]['quantity'] = $quantity;
            }
            CartModel::writeLines($pdo, $userId, $lines);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $error;
        }
        return self::response($pdo, $userId, $fulfillment);
    }

    /** Remove one exact product/option variant. */
    public static function remove(PDO $pdo, int $userId, array $input): array
    {
        $fulfillment = ($input['fulfillment'] ?? '') === 'Delivery' ? 'Delivery' : 'Pickup';
        $code = trim((string)($input['productId'] ?? $input['id'] ?? ''));
        if ($code === '' || strlen($code) > 80) fail(422, 'Choose a valid product.');

        // Removal must remain available when a product is archived, sold out,
        // or its option definitions have changed since the line was added.
        // Normalize the submitted selection exactly like the stored cart key,
        // then delete only that customer's matching product/option variant.
        $submitted = $input['options'] ?? [];
        if (!is_array($submitted) || count($submitted) > 20) fail(422, 'That cart item could not be identified. Refresh and try again.');
        $options = [];
        foreach ($submitted as $key => $raw) {
            $key = trim((string)$key);
            $selected = is_array($raw) ? (string)($raw['label'] ?? '') : (string)$raw;
            if ($key === '' || mb_strlen($key) > 80 || mb_strlen($selected) > 120) {
                fail(422, 'That cart item could not be identified. Refresh and try again.');
            }
            if ($selected !== '') $options[$key] = $selected;
        }
        ksort($options);
        $optionsJson = json_encode($options, JSON_UNESCAPED_UNICODE);
        if (!is_string($optionsJson)) fail(422, 'That cart item could not be identified. Refresh and try again.');
        $variantHash = hash('sha256', $optionsJson);

        $pdo->beginTransaction();
        try {
            $find = $pdo->prepare('SELECT id FROM products WHERE product_code=?');
            $find->execute([$code]);
            $productId = (int)$find->fetchColumn();
            $lines = CartModel::readLines($pdo, $userId, true);
            $before = count($lines);
            $lines = array_values(array_filter($lines, static fn(array $line): bool =>
                !($productId > 0 && $line['product_id'] === $productId && $line['variant_hash'] === $variantHash)));
            if (count($lines) === $before) fail(404, 'That cart item was not found. Refresh and try again.');
            CartModel::writeLines($pdo, $userId, $lines);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $error;
        }
        return self::response($pdo, $userId, $fulfillment);
    }

    /** Short-lived session token that prevents double-submitted cart writes. */
    public static function beginRequest(string $requestId): bool
    {
        if (!preg_match('/^[A-Za-z0-9_-]{16,80}$/', $requestId)) {
            fail(422, 'Request token is missing or invalid. Please retry.');
        }
        $now = time();
        $requests = $_SESSION['cart_requests'] ?? [];
        if (!is_array($requests)) $requests = [];
        foreach ($requests as $token => $created) {
            if (!is_int($created) || $now - $created > 60) unset($requests[$token]);
        }
        if (isset($requests[$requestId])) return false;
        $requests[$requestId] = $now;
        if (count($requests) > 40) $requests = array_slice($requests, -40, null, true);
        $_SESSION['cart_requests'] = $requests;
        return true;
    }

    public static function lineKey(string $productId, array $options): string
    {
        ksort($options);
        $suffix = [];
        foreach ($options as $key => $value) $suffix[] = $key . '=' . $value;
        return $productId . '::' . implode('|', $suffix);
    }

    private static function findLine(array $lines, int $productId, string $variantHash): ?int
    {
        foreach ($lines as $index => $line) {
            if ($line['product_id'] === $productId && $line['variant_hash'] === $variantHash) return $index;
        }
        return null;
    }

    private static function validateLine(PDO $pdo, array $input, bool $withLock, bool $allowMissingQuantity = false): array
    {
        $code = trim((string)($input['productId'] ?? $input['id'] ?? ''));
        if ($code === '' || strlen($code) > 80) fail(422, 'Choose a valid product.');
        $sql = 'SELECT p.id, p.product_code, p.name, p.price, p.product_status, p.availability,
                       p.options_json, p.description, p.image_path, p.stock_quantity
                FROM products p WHERE p.product_code=?' . ($withLock ? ' FOR UPDATE' : ' LIMIT 1');
        $stmt = $pdo->prepare($sql);
        $stmt->execute([$code]);
        $product = $stmt->fetch();
        if (!$product || $product['product_status'] !== 'active' || !(bool)$product['availability']) {
            fail(409, 'That product is unavailable. Refresh the menu and try again.');
        }
        $quantity = (int)($input['quantity'] ?? 1);
        if (!$allowMissingQuantity && ($quantity < 1 || $quantity > 99)) {
            fail(422, 'Choose a quantity between 1 and 99.');
        }
        $stock = (int)($product['stock_quantity'] ?? 0);
        if (!$allowMissingQuantity && $stock < $quantity) {
            fail(409, $product['name'] . ' does not have enough stock available.');
        }
        $definitions = json_decode((string)($product['options_json'] ?? '[]'), true);
        if (!is_array($definitions)) $definitions = [];
        $submitted = is_array($input['options'] ?? null) ? $input['options'] : [];
        $options = self::validateOptions($product['name'], $definitions, $submitted);
        ksort($options);
        $optionsJson = (string)json_encode($options, JSON_UNESCAPED_UNICODE);
        return [
            'productId' => (string)$product['product_code'],
            'productDbId' => (int)$product['id'],
            'name' => (string)$product['name'],
            'description' => (string)($product['description'] ?? ''),
            'image' => (string)($product['image_path'] ?? ''),
            'quantity' => $quantity,
            'options' => $options,
            'optionsJson' => $optionsJson,
            'variantHash' => hash('sha256', $optionsJson),
            'notes' => mb_substr((string)($input['notes'] ?? ''), 0, 500),
            'stock' => $stock,
        ];
    }

    private static function validateOptions(string $productName, array $definitions, array $submitted): array
    {
        $clean = [];
        foreach ($definitions as $group) {
            if (!is_array($group)) continue;
            $key = (string)($group['key'] ?? '');
            if ($key === '') continue;
            $raw = $submitted[$key] ?? '';
            $selected = is_array($raw) ? (string)($raw['label'] ?? '') : (string)$raw;
            if ($selected === '') {
                if (!empty($group['required'])) {
                    fail(422, 'Choose ' . (string)($group['label'] ?? $key) . ' for ' . $productName . '.');
                }
                continue;
            }
            $found = false;
            foreach (($group['choices'] ?? []) as $choice) {
                if (($choice['label'] ?? '') === $selected) { $found = true; break; }
            }
            if (!$found) fail(422, 'A product option is invalid. Refresh the menu and try again.');
            $clean[$key] = $selected;
        }
        if (count($submitted) > count($clean)) {
            foreach ($submitted as $key => $value) {
                if (!array_key_exists((string)$key, $clean)) {
                    fail(422, 'A product option is invalid. Refresh the menu and try again.');
                }
            }
        }
        return $clean;
    }

    private static function unitFromProduct(array $product, array $options): float
    {
        $unit = (float)($product['price'] ?? 0);
        $definitions = json_decode((string)($product['options_json'] ?? '[]'), true);
        if (!is_array($definitions)) return $unit;
        foreach ($definitions as $group) {
            $key = (string)($group['key'] ?? '');
            if ($key === '' || !array_key_exists($key, $options)) continue;
            foreach (($group['choices'] ?? []) as $choice) {
                if (($choice['label'] ?? '') === $options[$key]) {
                    $unit += (float)($choice['price'] ?? 0);
                    break;
                }
            }
        }
        return round($unit, 2);
    }
}
