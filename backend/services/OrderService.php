<?php
declare(strict_types=1);

/**
 * Transactional order creation, stock movement, and visitor attribution.
 */

final class OrderService
{
    public static function create(PDO $pdo, array $input, array $actor): array
    {
        $channel = ($input['channel'] ?? '') === 'pos' ? 'pos' : 'online';
        if ($channel === 'pos' && !in_array($actor['role'], ['admin','cashier'], true)) fail(403,'Only staff can create counter transactions.');
        if ($channel === 'online' && $actor['role'] !== 'customer') fail(401,'Sign in with a customer account to place an online order.');
        $key = trim((string)($input['idempotencyKey'] ?? ''));
        if (!preg_match('/^[A-Za-z0-9_-]{16,80}$/',$key)) fail(422,'Order token is missing or invalid. Please retry checkout.');
        $items = $input['items'] ?? [];
        if (!is_array($items) || !$items || count($items) > 50) fail(422,'Add valid products before completing the order.');
        $fulfillment = ($input['fulfillment'] ?? '') === 'Delivery' ? 'Delivery' : 'Pickup';
        if ($channel === 'pos') $fulfillment = 'Pickup';
        $name = trim((string)($input['customer'] ?? $input['name'] ?? $actor['full_name']));
        $email = strtolower(trim((string)($input['customerEmail'] ?? $actor['email'])));
        $phone = trim((string)($input['phone'] ?? $actor['phone'] ?? ''));
        if ($channel === 'online' && (mb_strlen($name)<2 || !valid_email($email) || mb_strlen($phone)<6)) fail(422,'Enter your name, valid email, and contact number.');
        $address = trim((string)($input['address'] ?? ''));
        if ($fulfillment === 'Delivery' && mb_strlen($address)<8) fail(422,'Enter a complete delivery address.');
        $method = mb_substr(trim((string)($input['payment'] ?? $input['paymentMethod'] ?? 'Cash')),0,40);
        if (in_array($method, ['Pay at Pickup', 'Pay on Delivery'], true)) $method = 'Cash';
        if (!in_array($method, ['Cash', 'GCash', 'Maya', 'Card'], true)) fail(422,'Choose Cash, GCash, Maya, or Card.');
        $store = SettingsModel::store($pdo); $deliveryFee = $fulfillment === 'Delivery' ? (float)($store['deliveryFee'] ?? 0) : 0;
        $taxRate = max(0,min(1,(float)($store['taxRate'] ?? 0)));
        $pdo->beginTransaction();
        try {
            $prior = $pdo->prepare('SELECT id, order_number FROM orders WHERE idempotency_key=? AND channel=? AND '.($channel==='online'?'customer_id=?':'cashier_id=?'));
            $prior->execute([$key,$channel,(int)$actor['id']]);
            if ($found=$prior->fetch()) {
                $pdo->rollBack();
                $existing = array_values(array_filter(OrderModel::rows($pdo,$actor),static fn(array $row): bool => $row['id']===$found['order_number']))[0] ?? null;
                return ['duplicate'=>true,'order'=>$existing];
            }
            $locked = $pdo->prepare("SELECT p.id, p.product_code, p.name, p.price, p.product_status, p.availability, p.options_json, p.stock_quantity FROM products p WHERE p.product_code=? FOR UPDATE");
            $clean = []; $subtotal = 0.0;
            foreach ($items as $line) {
                $locked->execute([(string)($line['id'] ?? '')]); $product=$locked->fetch();
                if (!$product || $product['product_status']!=='active' || !(bool)$product['availability']) fail(409,'A selected product is unavailable. Refresh the menu and try again.');
                $qty=max(1,min(99,(int)($line['quantity'] ?? 1))); $stock=(int)($product['stock_quantity'] ?? 0);
                if ($stock < $qty) fail(409,$product['name'].' does not have enough stock available.');
                $unit=(float)$product['price']; $options=is_array($line['options'] ?? null)?$line['options']:[];
                $optionDefs=json_decode((string)($product['options_json'] ?? '[]'),true) ?: [];
                foreach ($optionDefs as $group) {
                    $keyName=(string)($group['key'] ?? ''); $rawSelected=$options[$keyName] ?? '';
                    $selected=is_array($rawSelected)?(string)($rawSelected['label'] ?? ''):(string)$rawSelected;
                    if ($selected==='') { if (!empty($group['required'])) fail(422,'Choose '.$group['label']. ' for '.$product['name'].'.'); continue; }
                    $choiceFound=false;
                    foreach (($group['choices'] ?? []) as $choice) if (($choice['label'] ?? '')===$selected) { $unit+=(float)($choice['price'] ?? 0); $choiceFound=true; break; }
                    if (!$choiceFound) fail(422,'A product option is invalid. Refresh the menu and try again.');
                }
                $lineSubtotal=round($unit*$qty,2); $subtotal+=$lineSubtotal;
                $clean[]=['productId'=>(int)$product['id'],'id'=>(string)$product['product_code'],'name'=>$product['name'],'quantity'=>$qty,'price'=>$unit,'subtotal'=>$lineSubtotal,'options'=>$options,'notes'=>mb_substr((string)($line['notes'] ?? ''),0,500),'stock'=>$stock];
            }
            $subtotal=round($subtotal,2); $tax=round($subtotal*$taxRate,2); $total=round($subtotal+$tax+$deliveryFee,2);
            $cashCollected = $channel === 'pos' && $method === 'Cash';
            $paid = $cashCollected ? max(0,(float)($input['amountPaid'] ?? $input['paid'] ?? 0)) : 0;
            if ($cashCollected && $paid<$total) fail(422,'Amount received is less than the total.');
            $paymentStatus=$cashCollected?'paid':'pending'; $change=$cashCollected?round($paid-$total,2):0;
            $status=$channel==='pos' && $cashCollected?'Preparing':'New';
            $orderNumber = '#'.gmdate('ymd').strtoupper(bin2hex(random_bytes(3)));
            $visitorId = null;
            if ($channel === 'online') {
                $candidate = strtolower(trim((string)($_SESSION['analytics_visitor_id'] ?? '')));
                if (preg_match('/^[a-f0-9-]{36}$/', $candidate)) $visitorId = $candidate;
            }
            $stmt=$pdo->prepare('INSERT INTO orders (order_number,idempotency_key,customer_id,cashier_id,channel,customer_name,customer_email,customer_phone,fulfillment,delivery_address,order_note,subtotal,tax_amount,delivery_fee,total_amount,order_status,visitor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
            $stmt->execute([$orderNumber,$key,$channel==='online'?(int)$actor['id']:null,$channel==='pos'?(int)$actor['id']:null,$channel,$name,$email,$phone,$fulfillment,$address ?: null,mb_substr((string)($input['note'] ?? ''),0,1000),$subtotal,$tax,$deliveryFee,$total,$status,$visitorId]);
            $orderDbId=(int)$pdo->lastInsertId();
            $itemStmt=$pdo->prepare('INSERT INTO order_items (order_id,product_id,product_name,quantity,unit_price,subtotal,options_json,notes) VALUES (?,?,?,?,?,?,?,?)');
            $stockStmt=$pdo->prepare('UPDATE products SET stock_quantity=stock_quantity-? WHERE id=? AND stock_quantity>=?');
            $movement=$pdo->prepare('INSERT INTO inventory_transactions (product_id,user_id,order_id,transaction_type,quantity_change,previous_stock,new_stock,notes) VALUES (?,?,?,\'sale\',?,?,?,?)');
            foreach ($clean as $line) {
                $itemStmt->execute([$orderDbId,$line['productId'],$line['name'],$line['quantity'],$line['price'],$line['subtotal'],json_encode($line['options'],JSON_UNESCAPED_UNICODE),$line['notes']]);
                $stockStmt->execute([$line['quantity'],$line['productId'],$line['quantity']]);
                if ($stockStmt->rowCount()!==1) fail(409,$line['name'].' stock changed while completing this order.');
                $movement->execute([$line['productId'],(int)$actor['id'],$orderDbId,-$line['quantity'],$line['stock'],$line['stock']-$line['quantity'],'Order sale']);
            }
            $paymentReference='TRX'.gmdate('ymd').strtoupper(bin2hex(random_bytes(4)));
            $payment=$pdo->prepare('INSERT INTO payments (order_id,payment_method,amount_paid,change_amount,payment_status,transaction_reference,paid_at) VALUES (?,?,?,?,?,?,?)');
            $payment->execute([$orderDbId,$method,$paid,$change,$paymentStatus,$paymentReference,$paymentStatus==='paid'?date('Y-m-d H:i:s'):null]);
            if ($channel==='online') $pdo->prepare("UPDATE users SET cart_json='[]' WHERE id=?")->execute([(int)$actor['id']]);
            $version=bump_version(); audit($actor,'order.create',$orderNumber,$channel.' order'); $pdo->commit();
            return ['duplicate'=>false,'order'=>['id'=>$orderNumber,'createdAt'=>date('Y-m-d H:i:s'),'status'=>$status,'channel'=>$channel,'customer'=>$name,'customerEmail'=>$email,'customerPhone'=>$phone,'items'=>$clean,'subtotal'=>$subtotal,'tax'=>$tax,'deliveryFee'=>$deliveryFee,'total'=>$total,'payment'=>$method,'paymentStatus'=>$paymentStatus,'amountPaid'=>$paid,'changeAmount'=>$change,'fulfillment'=>$fulfillment,'address'=>$address,'note'=>$input['note'] ?? '','cashierId'=>$channel==='pos'?(string)$actor['id']:null,'placedBy'=>$actor['full_name']],'version'=>$version];
        } catch (Throwable $error) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $error; }
    }
}
