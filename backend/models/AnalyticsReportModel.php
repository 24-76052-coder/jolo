<?php
declare(strict_types=1);

/**
 * Website analytics queries for the Reports Center.
 */

final class AnalyticsReportModel
{
    private const PAID_SALE = "o.order_status IN ('Delivered','Completed') AND pay.payment_status='paid'";

    private static function rows(PDO $pdo, string $sql, array $params = []): array
    {
        $stmt = $pdo->prepare($sql); $stmt->execute($params); return $stmt->fetchAll();
    }
    private static function scalar(PDO $pdo, string $sql, array $params = []): float
    {
        $stmt = $pdo->prepare($sql); $stmt->execute($params); return (float)($stmt->fetchColumn() ?: 0);
    }
    private static function eventCount(PDO $pdo, string $type, string $start, string $end, bool $unique = false): int
    {
        $column = $unique ? 'COUNT(DISTINCT visitor_id)' : 'COUNT(*)';
        return (int)self::scalar($pdo, "SELECT $column FROM website_analytics_events WHERE event_type=? AND created_at BETWEEN ? AND ?", [$type,$start,$end]);
    }
    private static function eventAvailable(PDO $pdo): bool
    {
        try { $pdo->query('SELECT 1 FROM website_analytics_events LIMIT 0'); return true; } catch (PDOException) { return false; }
    }
    /** Visitors with a website visit followed by a completed order. */
    private static function convertedVisitors(PDO $pdo, string $start, string $end): int
    {
        return (int)self::scalar(
            $pdo,
            "SELECT COUNT(*) FROM (
                SELECT visitor_id,
                    MIN(CASE WHEN event_type='website_visit' THEN created_at END) visit_at,
                    MIN(CASE WHEN event_type='order_completed' THEN created_at END) order_at
                 FROM website_analytics_events
                 WHERE created_at BETWEEN ? AND ?
                 GROUP BY visitor_id
             ) v
             WHERE visit_at IS NOT NULL AND order_at IS NOT NULL AND order_at >= visit_at",
            [$start, $end]
        );
    }

    /**
     * Count visitors who reached each funnel stage in chronological order.
     * A single grouped scan replaces the previous six derived-table joins,
     * which were slow enough to be killed by strict database timeouts on a
     * busy store. A stage with no matching event stops that visitor's path.
     */
    private static function funnelCounts(PDO $pdo, string $start, string $end): array
    {
        $visitors = self::rows(
            $pdo,
            "SELECT visitor_id,
                MIN(CASE WHEN event_type='website_visit' THEN created_at END) v1,
                MIN(CASE WHEN event_type='product_view' THEN created_at END) v2,
                MIN(CASE WHEN event_type='product_interest' THEN created_at END) v3,
                MIN(CASE WHEN event_type IN ('customer_login','add_to_cart') THEN created_at END) v4,
                MIN(CASE WHEN event_type='add_to_cart' THEN created_at END) v5,
                MIN(CASE WHEN event_type='order_completed' THEN created_at END) v6
             FROM website_analytics_events
             WHERE created_at BETWEEN ? AND ?
             GROUP BY visitor_id",
            [$start, $end]
        );

        $counts = [0, 0, 0, 0, 0, 0];
        foreach ($visitors as $visitor) {
            $previous = null;
            for ($stage = 1; $stage <= 6; $stage++) {
                $time = $visitor['v' . $stage];
                if ($time === null || ($previous !== null && strcmp((string)$time, (string)$previous) < 0)) {
                    break;
                }
                $counts[$stage - 1]++;
                $previous = $time;
            }
        }
        return $counts;
    }
    private static function revenue(PDO $pdo, string $start, string $end): array
    {
        $row = self::rows($pdo, 'SELECT COUNT(*) orders,COALESCE(SUM(o.total_amount),0) revenue FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE '.self::PAID_SALE.' AND o.created_at BETWEEN ? AND ?', [$start,$end])[0] ?? [];
        return ['orders'=>(int)($row['orders']??0),'revenue'=>round((float)($row['revenue']??0),2),'average'=>!empty($row['orders'])?round((float)$row['revenue']/(int)$row['orders'],2):0];
    }

    public static function get(PDO $pdo, string $type, string $start, string $end): array
    {
        $summary = []; $rows = []; $series = []; $charts = []; $breakdowns = [];
        switch ($type) {
            case 'overview':
            case 'sales':
                $sales = self::revenue($pdo,$start,$end);
                $statuses = self::rows($pdo,'SELECT order_status status,COUNT(*) count FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY order_status',[$start,$end]);
                $map=[]; foreach($statuses as $r) $map[$r['status']]=(int)$r['count'];
                $summary=['revenue'=>$sales['revenue'],'orders'=>$sales['orders'],'totalOrders'=>array_sum($map),'completedOrders'=>($map['Delivered']??0)+($map['Completed']??0),'pendingOrders'=>$map['New']??0,'cancelledOrders'=>$map['Cancelled']??0,'processingOrders'=>($map['Confirmed']??0)+($map['Preparing']??0),'readyOrders'=>($map['Ready for Pickup']??0),'outForDelivery'=>$map['Out for Delivery']??0,'average'=>$sales['average'],'customers'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM users WHERE role='customer'"),'newCustomers'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM users WHERE role='customer' AND created_at BETWEEN ? AND ?",[$start,$end])];
                $analytics=self::eventAvailable($pdo);
                $summary['visitors']=$analytics?self::eventCount($pdo,'website_visit',$start,$end,true):0;
                if($analytics){
                    $summary['newVisitors']=(int)self::scalar($pdo,"SELECT COUNT(DISTINCT e.visitor_id) FROM website_analytics_events e WHERE e.event_type='website_visit' AND e.created_at BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM website_analytics_events old WHERE old.visitor_id=e.visitor_id AND old.event_type='website_visit' AND old.created_at<?)",[$start,$end,$start]);
                    $summary['returningVisitors']=max(0,$summary['visitors']-$summary['newVisitors']);
                } else {
                    $summary['newVisitors']=0; $summary['returningVisitors']=0;
                }
                foreach(['product_view'=>'productViews','product_interest'=>'productInterest','add_to_cart'=>'cartAdds','customer_login'=>'customerLogins','order_completed'=>'trackedPurchases'] as $event=>$key) $summary[$key]=$analytics?self::eventCount($pdo,$event,$start,$end,true):0;
                $converted=$analytics?self::convertedVisitors($pdo,$start,$end):0;
                $summary['conversionRate']=$summary['visitors']?round(($converted/$summary['visitors'])*100,2):0;
                $format = (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days > 70 ? '%Y-%m' : '%Y-%m-%d';
                $series=self::rows($pdo,"SELECT DATE_FORMAT(o.created_at,?) label,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$format,$start,$end]);
                $trafficSeries=self::eventAvailable($pdo)?self::rows($pdo,"SELECT DATE_FORMAT(created_at,?) label,COUNT(DISTINCT visitor_id) visitors FROM website_analytics_events WHERE event_type='website_visit' AND created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$format,$start,$end]):[];
                $charts['traffic']=$trafficSeries;
                $charts['orderStatus']=$statuses;
                $charts['customerGrowth']=self::rows($pdo,"SELECT DATE_FORMAT(created_at,?) label,COUNT(*) customers FROM users WHERE role='customer' AND created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$format,$start,$end]);
                if ($type === 'sales') {
                    $breakdowns['products']=self::rows($pdo,"SELECT p.name,COALESCE(SUM(oi.quantity),0) quantity,COALESCE(SUM(oi.subtotal),0) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN payments pay ON pay.order_id=o.id JOIN products p ON p.id=oi.product_id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY p.id,p.name ORDER BY revenue DESC LIMIT 100",[$start,$end]);
                    $breakdowns['categories']=self::rows($pdo,"SELECT c.name category,COALESCE(SUM(s.revenue),0) revenue FROM categories c LEFT JOIN products p ON p.category_id=c.id LEFT JOIN (SELECT oi.product_id,SUM(oi.subtotal) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY oi.product_id) s ON s.product_id=p.id GROUP BY c.id,c.name ORDER BY revenue DESC",[$start,$end]);
                    $breakdowns['weekly']=self::rows($pdo,"SELECT DATE_FORMAT(DATE_SUB(o.created_at,INTERVAL WEEKDAY(o.created_at) DAY),'%Y-%m-%d') label,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$start,$end]);
                    $breakdowns['monthly']=self::rows($pdo,"SELECT DATE_FORMAT(o.created_at,'%Y-%m') label,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$start,$end]);
                    $breakdowns['yearly']=self::rows($pdo,"SELECT YEAR(o.created_at) label,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY YEAR(o.created_at) ORDER BY label",[$start,$end]);
                }
                $rows=$series; break;
            case 'funnel':
                if(!self::eventAvailable($pdo)){ $summary=['available'=>false]; break; }
                $stages=[
                    [['website_visit'],'Website Visitors','People who visited the Trippers Coffee website.','website_visit'],
                    [['product_view'],'Viewed Products','People who opened product details.','product_view'],
                    [['product_interest'],'Product Interest','People who interacted with product options.','product_interest'],
                    [['customer_login','add_to_cart'],'Customer Login','Successful login. Already signed-in customers are counted when they add to cart because cart actions require sign-in.','customer_login'],
                    [['add_to_cart'],'Added to Cart','People who successfully added a product, including Buy Now.','add_to_cart'],
                    [['order_completed'],'Completed Orders','Visitors linked to a paid online order marked delivered or completed.','order_completed'],
                ];
                $counts=self::funnelCounts($pdo,$start,$end);
                $visitors=$counts[0];
                $rows=[]; $previous=$visitors;
                foreach($stages as $index=>[$events,$label,$description,$rawEvent]) {
                    $count=$counts[$index];
                    $rows[]=['stage'=>$label,'description'=>$description,'events'=>self::eventCount($pdo,$rawEvent,$start,$end),'uniqueVisitors'=>$count,'conversion'=>$previous?round($count/$previous*100,2):0,'dropOff'=>max(0,$previous-$count),'dropOffPercent'=>$previous?round(max(0,$previous-$count)/$previous*100,2):0];
                    $previous=$count;
                }
                $completed=(int)($rows[count($rows)-1]['uniqueVisitors'] ?? 0);
                $biggest=[]; foreach(array_slice($rows,1) as $r) if(!$biggest||$r['dropOff']>$biggest['dropOff']) $biggest=$r;
                $summary=['available'=>true,'overallConversion'=>$visitors?round($completed/$visitors*100,2):0,'visitors'=>$visitors,'completed'=>$completed,'biggestDropOff'=>$biggest['stage']??'No drop-off','biggestDropOffCount'=>$biggest['dropOff']??0]; break;
            case 'traffic':
                if(!self::eventAvailable($pdo)){ $summary=['available'=>false]; break; }
                $summary=['visits'=>self::eventCount($pdo,'website_visit',$start,$end),'visitors'=>self::eventCount($pdo,'website_visit',$start,$end,true)];
                $summary['newVisitors']=(int)self::scalar($pdo,"SELECT COUNT(DISTINCT e.visitor_id) FROM website_analytics_events e WHERE e.event_type='website_visit' AND e.created_at BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM website_analytics_events old WHERE old.visitor_id=e.visitor_id AND old.event_type='website_visit' AND old.created_at<?)",[$start,$end,$start]);
                $summary['returningVisitors']=max(0,$summary['visitors']-$summary['newVisitors']);
                $rows=self::rows($pdo,"SELECT page_url page,COUNT(*) visits,COUNT(DISTINCT visitor_id) visitors FROM website_analytics_events WHERE event_type='website_visit' AND created_at BETWEEN ? AND ? GROUP BY page_url ORDER BY visits DESC LIMIT 20",[$start,$end]);
                $series=self::rows($pdo,"SELECT DATE_FORMAT(created_at,'%Y-%m-%d') label,COUNT(DISTINCT visitor_id) visitors,COUNT(*) visits FROM website_analytics_events WHERE event_type='website_visit' AND created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$start,$end]); break;
            case 'products':
                $analytics=self::eventAvailable($pdo);
                $viewJoin=$analytics?"(SELECT product_id,COUNT(*) views FROM website_analytics_events WHERE event_type='product_view' AND created_at BETWEEN ? AND ? GROUP BY product_id)":"(SELECT NULL product_id,0 views WHERE 1=0)";
                $addJoin=$analytics?"(SELECT product_id,COUNT(*) adds FROM website_analytics_events WHERE event_type='add_to_cart' AND created_at BETWEEN ? AND ? GROUP BY product_id)":"(SELECT NULL product_id,0 adds WHERE 1=0)";
                $params=[$start,$end];
                if($analytics) $params=[$start,$end,$start,$end,...$params];
                $rows=self::rows($pdo,"SELECT p.id,p.name,p.image_path image,c.name category,COALESCE(v.views,0) views,COALESCE(a.adds,0) addedToCart,COALESCE(s.quantity,0) quantitySold,COALESCE(s.revenue,0) revenue FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN $viewJoin v ON v.product_id=p.id LEFT JOIN $addJoin a ON a.product_id=p.id LEFT JOIN (SELECT oi.product_id,SUM(oi.quantity) quantity,SUM(oi.subtotal) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY oi.product_id) s ON s.product_id=p.id WHERE p.product_status='active' ORDER BY quantitySold DESC,views DESC",$params);
                $summary=['totalProducts'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM products WHERE product_status='active'")];
                $series=self::rows($pdo,"SELECT c.name category,COALESCE(SUM(s.quantity),0) quantity,COALESCE(SUM(s.revenue),0) revenue FROM categories c LEFT JOIN products p ON p.category_id=c.id LEFT JOIN (SELECT oi.product_id,SUM(oi.quantity) quantity,SUM(oi.subtotal) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY oi.product_id) s ON s.product_id=p.id GROUP BY c.id,c.name ORDER BY revenue DESC",[$start,$end]); break;
            case 'customers':
                $analytics=self::eventAvailable($pdo);
                $activeCustomers=$analytics?(int)self::scalar($pdo,"SELECT COUNT(DISTINCT customer_id) FROM website_analytics_events WHERE event_type='customer_login' AND customer_id IS NOT NULL AND created_at BETWEEN ? AND ?",[$start,$end]):0;
                $logins=$analytics?self::eventCount($pdo,'customer_login',$start,$end):0;
                $summary=['totalCustomers'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM users WHERE role='customer'"),'newCustomers'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM users WHERE role='customer' AND created_at BETWEEN ? AND ?",[$start,$end]),'activeCustomers'=>$activeCustomers,'placedOrders'=>(int)self::scalar($pdo,"SELECT COUNT(DISTINCT customer_id) FROM orders WHERE customer_id IS NOT NULL AND created_at BETWEEN ? AND ?",[$start,$end]),'returningCustomers'=>(int)self::scalar($pdo,"SELECT COUNT(DISTINCT o.customer_id) FROM orders o WHERE o.customer_id IS NOT NULL AND o.created_at BETWEEN ? AND ? AND EXISTS(SELECT 1 FROM orders prior WHERE prior.customer_id=o.customer_id AND prior.created_at<?)",[$start,$end,$start]),'orderedCustomers'=>(int)self::scalar($pdo,"SELECT COUNT(DISTINCT o.customer_id) FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE o.customer_id IS NOT NULL AND ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ?",[$start,$end]),'emailSignups'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM users WHERE role='customer' AND created_at BETWEEN ? AND ?",[$start,$end]),'logins'=>$logins];
                $series=self::rows($pdo,"SELECT DATE_FORMAT(created_at,'%Y-%m-%d') label,COUNT(*) customers FROM users WHERE role='customer' AND created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$start,$end]);
                $summary['abandonedCarts']='Current cart snapshots only; past abandonment cannot be measured.'; break;
            case 'orders':
                $sales=self::revenue($pdo,$start,$end);
                $summary=['orders'=>(int)self::scalar($pdo,'SELECT COUNT(*) FROM orders WHERE created_at BETWEEN ? AND ?',[$start,$end]),'completedOrders'=>$sales['orders'],'revenue'=>$sales['revenue'],'average'=>$sales['average']];
                $rows=self::rows($pdo,'SELECT order_status status,COUNT(*) count,ROUND(AVG(total_amount),2) averageOrder FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY order_status ORDER BY count DESC',[$start,$end]);
                $series=self::rows($pdo,"SELECT DATE_FORMAT(created_at,'%Y-%m-%d') label,COUNT(*) orders FROM orders WHERE created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$start,$end]); break;
            case 'inventory':
                $summary=['products'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM products"),'availableStock'=>(int)self::scalar($pdo,"SELECT COALESCE(SUM(stock_quantity),0) FROM products"),'lowStock'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM products WHERE product_status='active' AND stock_quantity>0 AND stock_quantity<=low_stock_threshold"),'outOfStock'=>(int)self::scalar($pdo,"SELECT COUNT(*) FROM products WHERE product_status='active' AND stock_quantity=0"),'inventoryValue'=>(float)self::scalar($pdo,'SELECT COALESCE(SUM(stock_quantity*cost),0) FROM products')];
                $rows=self::rows($pdo,'SELECT p.product_code id,p.name,c.name category,p.stock_quantity stock,p.low_stock_threshold threshold,ROUND(p.stock_quantity*p.cost,2) stock_value FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.stock_quantity ASC');
                $series=self::rows($pdo,'SELECT t.transaction_type type,COUNT(*) movements,SUM(ABS(t.quantity_change)) quantity FROM inventory_transactions t WHERE t.created_at BETWEEN ? AND ? GROUP BY t.transaction_type ORDER BY quantity DESC',[$start,$end]); break;
            case 'payments':
                $summary=['totalPayments'=>(int)self::scalar($pdo,'SELECT COUNT(*) FROM payments p WHERE p.created_at BETWEEN ? AND ?',[$start,$end])];
                foreach(['paid'=>'successful','pending'=>'pending','failed'=>'failed','refunded'=>'refunded'] as $status=>$key) $summary[$key]=(int)self::scalar($pdo,'SELECT COUNT(*) FROM payments p WHERE p.payment_status=? AND p.created_at BETWEEN ? AND ?',[$status,$start,$end]);
                $rows=self::rows($pdo,'SELECT p.payment_method method,p.payment_status status,COUNT(*) count,ROUND(SUM(p.amount_paid),2) amount FROM payments p WHERE p.created_at BETWEEN ? AND ? GROUP BY p.payment_method,p.payment_status ORDER BY amount DESC',[$start,$end]);
                $series=self::rows($pdo,"SELECT DATE_FORMAT(p.created_at,'%Y-%m-%d') label,COUNT(*) payments,ROUND(SUM(p.amount_paid),2) amount FROM payments p WHERE p.payment_status='paid' AND p.created_at BETWEEN ? AND ? GROUP BY label ORDER BY label",[$start,$end]); break;
        }
        return ['type'=>$type,'from'=>$start,'to'=>$end,'summary'=>$summary,'rows'=>$rows,'series'=>$series,'charts'=>$charts,'breakdowns'=>$breakdowns];
    }
}
