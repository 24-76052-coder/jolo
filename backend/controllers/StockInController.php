<?php
declare(strict_types=1);

/**
 * Supplier stock-in records and stock updates.
 */

final class StockInController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        respond(['records' => SupplierModel::stockInRows($pdo)]);
    }

    public static function create(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);

        $supplierId = (int)($input['supplierId'] ?? 0);
        if ($supplierId > 0) {
            $check = $pdo->prepare("SELECT id FROM suppliers WHERE id=? AND status='active'");
            $check->execute([$supplierId]);
            if (!$check->fetchColumn()) fail(422, 'Choose an active supplier.');
        }

        $items = $input['items'] ?? [];
        if (!is_array($items) || !$items || count($items) > 50) fail(422, 'Add at least one product to receive.');
        $receivedAt = (string)($input['receivedAt'] ?? date('Y-m-d'));
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $receivedAt, $dateParts) ||
            !checkdate((int)$dateParts[2], (int)$dateParts[3], (int)$dateParts[1])) {
            fail(422, 'Enter a valid received date.');
        }

        $reference = '';
        $total = 0.0;
        $stockInId = 0;
        $lineCount = 0;

        $pdo->beginTransaction();
        try {
            $clean = [];
            $movements = [];
            $find = $pdo->prepare('SELECT p.id,p.name,p.stock_quantity FROM products p WHERE p.product_code=? OR CAST(p.id AS CHAR)=? FOR UPDATE');

            foreach ($items as $line) {
                $code = (string)($line['productId'] ?? $line['id'] ?? '');
                $qty = (int)($line['quantity'] ?? 0);
                $cost = max(0, round((float)($line['costPerUnit'] ?? 0), 2));
                if ($qty <= 0 || $qty > 100000) fail(422, 'Each received quantity must be between 1 and 100000.');

                $find->execute([$code, $code]);
                $product = $find->fetch();
                if (!$product) fail(404, 'A selected product was not found.');

                $id = (int)$product['id'];

                // Each product appears once in the receipt JSON, and the
                // inventory movement is also written once per product.
                if (!isset($clean[$id])) {
                    $clean[$id] = ['id' => $id, 'name' => $product['name'], 'qty' => 0, 'costTotal' => 0.0];
                }
                $clean[$id]['qty'] += $qty;
                $clean[$id]['costTotal'] += $qty * $cost;

                if (!isset($movements[$id])) {
                    $movements[$id] = ['id' => $id, 'name' => $product['name'], 'qty' => 0, 'previous' => (int)$product['stock_quantity']];
                }
                $movements[$id]['qty'] += $qty;
            }

            $total = 0.0;
            $clean = array_values(array_map(static function (array $line): array {
                $line['cost'] = round($line['costTotal'] / $line['qty'], 2);
                $line['lineTotal'] = round($line['qty'] * $line['cost'], 2);
                unset($line['costTotal']);
                return $line;
            }, $clean));
            foreach ($clean as $line) $total += $line['lineTotal'];
            $total = round($total, 2);
            $reference = 'SI' . gmdate('ymd') . strtoupper(bin2hex(random_bytes(3)));
            $itemsJson = json_encode(array_map(static fn(array $line): array => [
                'product_id' => $line['id'], 'quantity' => $line['qty'],
                'cost_per_unit' => $line['cost'], 'line_total' => $line['lineTotal'],
            ], array_values($clean)), JSON_UNESCAPED_UNICODE);
            if (!is_string($itemsJson)) fail(422, 'The stock-in receipt could not be saved.');
            $header = $pdo->prepare('INSERT INTO stock_in(reference,supplier_id,received_by,received_at,notes,total_cost,items_json) VALUES(?,?,?,?,?,?,?)');
            $header->execute([$reference, $supplierId ?: null, $user['id'], $receivedAt, mb_substr(trim((string)($input['notes'] ?? '')), 0, 1000) ?: null, $total, $itemsJson]);
            $stockInId = (int)$pdo->lastInsertId();
            $lineCount = count($clean);

            $stockStmt = $pdo->prepare('UPDATE products SET stock_quantity=stock_quantity+? WHERE id=?');
            $movement = $pdo->prepare("INSERT INTO inventory_transactions(product_id,user_id,transaction_type,quantity_change,previous_stock,new_stock,notes) VALUES(?,?,'restock',?,?,?,?)");
            foreach ($movements as $movementLine) {
                $newStock = $movementLine['previous'] + $movementLine['qty'];
                $stockStmt->execute([$movementLine['qty'], $movementLine['id']]);
                $movement->execute([$movementLine['id'], $user['id'], $movementLine['qty'], $movementLine['previous'], $newStock, 'Stock in ' . $reference]);
            }

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }

        audit($user, 'stock.receive', $reference, 'Received ' . $lineCount . ' product line(s)');
        bump_version();
        respond(['ok' => true, 'id' => (string)$stockInId, 'reference' => $reference, 'totalCost' => $total], 201);
    }
}
