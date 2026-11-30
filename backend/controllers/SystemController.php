<?php
declare(strict_types=1);

/**
 * Storefront state sync and system health checks.
 */

final class SystemController
{
    public static function health(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
         $pdo->query('SELECT 1'); respond(['ok'=>true,'database'=>'connected']);
    }

    public static function getState(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                $user=require_user(['admin','cashier','customer']); $snapshot=StateModel::snapshot($pdo,$user);
                respond(['version'=>(int)(setting('data_version',['value'=>1])['value'] ?? 1),'user'=>public_user($user),'state'=>$snapshot]);
    }

    public static function putState(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['admin','cashier','customer']); $key=$match[1]; $value=$input['value'] ?? null;
                $private=in_array($key,['trippersCart','trippersLastOrder','trippersCustomerName','trippersLoyaltyEmail'],true);
                if ($user['role']==='customer' && $key!=='trippersCart') fail(403,'Customers can only update their own cart.');
                if ($user['role']==='cashier' && !$private) fail(403,'Staff accounts cannot change administrative data.');
                if ($key==='trippersCart') { if(!is_array($value)) fail(422,'Cart data must be a list.'); CartModel::save($pdo,(int)$user['id'],$value); }
                elseif ($user['role']==='admin' && $key==='trippersProducts' && is_array($value)) {
                    $allowedCategories=['COFFEE','NON-COFFEE – ICED','PREMIUM NON-COFFEE','FRAPPE','UBE SERIES','MATCHA SERIES'];
                    $pdo->beginTransaction(); try {
                      $find=$pdo->prepare('SELECT id FROM products WHERE product_code=?');
                      $up=$pdo->prepare('INSERT INTO products (category_id,product_code,name,size,description,price,cost,image_path,availability,product_status,featured,best_seller,badge,emoji,included_items,options_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE category_id=VALUES(category_id),name=VALUES(name),size=VALUES(size),description=VALUES(description),price=VALUES(price),cost=VALUES(cost),image_path=VALUES(image_path),availability=VALUES(availability),product_status=VALUES(product_status),featured=VALUES(featured),best_seller=VALUES(best_seller),badge=VALUES(badge),emoji=VALUES(emoji),included_items=VALUES(included_items),options_json=VALUES(options_json)');
                      $findStatus=$pdo->prepare('SELECT product_status FROM products WHERE product_code=?');
                      foreach($value as $p){
                        $code=trim((string)($p['id']??''));$name=trim((string)($p['name']??''));$cat=trim((string)($p['category']??''));$image=(string)($p['image']??'');
                        if($code===''||$name===''||!in_array($cat,$allowedCategories,true))continue;
                        if(strlen($image)>1048576)fail(422,'Product images must be smaller than 1 MB.');
                        if($image!==''&&!preg_match('#^(?:data:image/[a-z0-9.+-]+;base64,|https://|/(?!/)|uploads/)#i',$image))fail(422,'Use an HTTPS URL, a project-relative path, or a data image.');
                        $cid=CatalogModel::categoryId($pdo,$cat);
                        $findStatus->execute([$code]);$oldStatus=(string)$findStatus->fetchColumn();
                        $status=array_key_exists('status',$p)?(strtolower((string)$p['status'])==='archived'?'archived':'active'):($oldStatus?:'active');
                        $included=is_array($p['includedItems']??null)?array_values(array_filter(array_map('strval',$p['includedItems']),'strlen')):[];
                        $up->execute([$cid,$code,mb_substr($name,0,150),mb_substr(trim((string)($p['size']??'')),0,40) ?: null,mb_substr((string)($p['description']??''),0,5000),max(0,(float)($p['price']??0)),max(0,(float)($p['cost']??0)),$image,(int)($p['enabled']??$p['available']??true),$status,(int)($p['featured']??false),(int)($p['bestSeller']??false),mb_substr((string)($p['badge']??''),0,40),mb_substr((string)($p['emoji']??''),0,20),json_encode($included,JSON_UNESCAPED_UNICODE),json_encode($p['options']??[],JSON_UNESCAPED_UNICODE)]);
                        $find->execute([$code]);$pid=(int)$find->fetchColumn();$stock=max(0,(int)($p['stock']??0));
                        $pdo->prepare('UPDATE products SET stock_quantity=?,low_stock_threshold=? WHERE id=?')->execute([$stock,max(0,(int)($p['lowStockThreshold']??5)),$pid]);
                      }
                      $pdo->commit();
                    } catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
                } elseif ($user['role']==='admin' && $key==='trippersAdminInventory' && is_array($value)) {
                    foreach($value as $code=>$qty){$stmt=$pdo->prepare('SELECT id,stock_quantity FROM products WHERE product_code=?');$stmt->execute([(string)$code]);$row=$stmt->fetch();if(!$row)continue;$next=max(0,(int)$qty);$delta=$next-(int)$row['stock_quantity'];if($delta===0)continue;$pdo->prepare('UPDATE products SET stock_quantity=? WHERE id=?')->execute([$next,$row['id']]);$pdo->prepare("INSERT INTO inventory_transactions(product_id,user_id,transaction_type,quantity_change,previous_stock,new_stock,notes) VALUES(?,?,'adjustment',?,?,?,?)")->execute([$row['id'],$user['id'],$delta,$row['stock_quantity'],$next,'Manual inventory adjustment']);}
                } elseif ($user['role']==='admin' && $key==='trippersProductStatus' && is_array($value)) {
                    $stmt=$pdo->prepare('UPDATE products SET product_status=? WHERE product_code=?');
                    foreach($value as $code=>$status){$stmt->execute([strtolower((string)$status)==='archived'?'archived':'active',(string)$code]);}
                } elseif ($user['role']==='admin' && $key==='trippersSettings' && is_array($value)) {
                    $settings=SettingsModel::store($pdo); foreach(['deliveryFee','taxRate'] as $field) if(isset($value[$field]))$settings[$field]=max(0,(float)$value[$field]);
                    $pdo->prepare("INSERT INTO system_settings(setting_key,setting_value,updated_by) VALUES('store',?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)")->execute([json_encode($settings,JSON_UNESCAPED_UNICODE),$user['id']]);
                } else fail(403,'This data group cannot be updated directly.');
                audit($user,'state.update',$key,'Updated application data');$version=bump_version();respond(['version'=>$version,'value'=>$value]);
    }

    public static function overview(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user=require_user(['admin']);$counts=$pdo->query("SELECT (SELECT COUNT(*) FROM users WHERE role='cashier' AND account_status='active') cashiers,(SELECT COUNT(*) FROM products WHERE product_status='active') products,(SELECT COUNT(*) FROM orders) orders,(SELECT COUNT(*) FROM users WHERE account_status='active') users,(SELECT COUNT(*) FROM users WHERE role='admin') admins")->fetch();$sales=$pdo->query("SELECT COALESCE(SUM(total_amount),0) revenue_today,COUNT(*) orders_today FROM orders WHERE order_status NOT IN ('Cancelled') AND DATE(created_at)=CURDATE()")->fetch();$low=(int)$pdo->query('SELECT COUNT(*) FROM products WHERE stock_quantity<=low_stock_threshold AND product_status=\'active\'')->fetchColumn();respond(['uptimeSeconds'=>0,'nodeVersion'=>'PHP / MySQL','platform'=>PHP_OS_FAMILY,'memoryUsedMb'=>round(memory_get_usage(true)/1048576,1),'storeSizeKb'=>0,'version'=>(int)(setting('data_version',['value'=>1])['value']??1),'maintenanceMode'=>(bool)(SettingsModel::store($pdo)['maintenanceMode']??false),'counts'=>array_map('intval',$counts),'revenueToday'=>(float)$sales['revenue_today'],'ordersToday'=>(int)$sales['orders_today'],'lowStockProducts'=>$low]);
    }

    /**
     * Safe, read-only environment details for the Settings > System Information
     * panel. Admin and staff can read this; no credentials or connection
     * strings are included.
     */
    public static function info(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin', 'cashier']);

        $store = SettingsModel::store($pdo);
        $databaseConnected = false;
        $databaseVersion = '';

        try {
            $pdo->query('SELECT 1');
            $databaseConnected = true;
            $databaseVersion = (string)$pdo->query('SELECT VERSION()')->fetchColumn();
        } catch (Throwable $error) {
            error_log('Trippers system info database check failed: ' . $error->getMessage());
        }

        respond([
            'applicationName' => (string)($store['storeName'] ?? 'Trippers Coffee'),
            'applicationVersion' => TRIPPERS_APP_VERSION,
            'phpVersion' => PHP_VERSION,
            'databaseDriver' => (string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME),
            'databaseStatus' => $databaseConnected ? 'Connected' : 'Unavailable',
            'databaseVersion' => $databaseVersion,
            'serverTime' => date('c'),
            'timezone' => date_default_timezone_get(),
            'platform' => PHP_OS_FAMILY,
            'memoryLimit' => (string)ini_get('memory_limit'),
            'maintenanceMode' => (bool)($store['maintenanceMode'] ?? false),
            'status' => $databaseConnected ? 'healthy' : 'degraded',
        ]);
    }
}
