<?php
declare(strict_types=1);

/**
 * Reports Center summaries, detailed reports, forecasts, and event tracking.
 */

final class ReportController
{
    public static function track(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        WebsiteAnalyticsService::record($pdo, $input, current_user());
        respond(['ok' => true]);
    }

    public static function get(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $type = (string)($_GET['type'] ?? 'overview');
        $supported = ['overview','funnel','traffic','products','customers','sales','orders','inventory','payments'];
        $legacy = ['daily','weekly','monthly','annual','low-stock','cashier','attendance','promotions'];
        if (!in_array($type, [...$supported,...$legacy], true)) fail(422, 'Choose a valid report.');
        $range=(string)($_GET['range'] ?? 'last30');
        if (in_array($type, ['daily','weekly','monthly','annual'], true) && !isset($_GET['range'])) $range=$type;
        [$start,$end]=ReportModel::rangeBounds($range,(string)($_GET['from'] ?? ''),(string)($_GET['to'] ?? ''));
        if (in_array($type,$supported,true)) {
            $result=AnalyticsReportModel::get($pdo,$type,$start,$end);
            if ($type==='orders' && !empty($_GET['status'])) {
                $status=(string)$_GET['status'];
                $allowed=['New','Confirmed','Preparing','Ready for Pickup','Out for Delivery','Delivered','Completed','Cancelled'];
                if (!in_array($status,$allowed,true)) fail(422,'Choose an existing order status.');
                $stmt=$pdo->prepare('SELECT order_number,order_status status,channel,total_amount amount,created_at FROM orders WHERE created_at BETWEEN ? AND ? AND order_status=? ORDER BY created_at DESC');
                $stmt->execute([$start,$end,$status]);
                $result['statusFilter']=$status;
                $result['filteredOrders']=$stmt->fetchAll();
            }
            [$prevStart,$prevEnd]=ReportModel::previousBounds($start,$end);
            $previousSales=ReportModel::salesTotals($pdo,$prevStart,$prevEnd);
            $result['previous']=['revenue'=>$previousSales['revenue'],'orders'=>$previousSales['orders']];
            $result['range']=$range;
            $result['periodLabel']=substr($start,0,10).' – '.substr($end,0,10);
            respond($result);
        }
        [$prevStart,$prevEnd]=ReportModel::previousBounds($start,$end);
        $current=ReportModel::salesTotals($pdo,$start,$end); $previous=ReportModel::salesTotals($pdo,$prevStart,$prevEnd);
        $summary=['revenue'=>$current['revenue'],'orders'=>$current['orders'],'online'=>$current['online'],'pos'=>$current['pos'],'previousRevenue'=>$previous['revenue'],'previousOrders'=>$previous['orders'],'average'=>($current['orders']?round($current['revenue']/$current['orders'],2):0),'cancelled'=>0];
        $cancel=$pdo->prepare("SELECT COUNT(*) FROM orders WHERE created_at BETWEEN ? AND ? AND order_status='Cancelled'");$cancel->execute([$start,$end]);$summary['cancelled']=(int)$cancel->fetchColumn();
        $rows=[];$series=[];
        if(in_array($type,['daily','weekly','monthly','annual'],true)){$series=ReportModel::salesSeries($pdo,$start,$end,$type==='annual'?'month':'day');$rows=$series;}
        elseif($type==='low-stock'){$rows=$pdo->query("SELECT p.product_code id,p.name,p.stock_quantity stock,p.low_stock_threshold threshold FROM products p WHERE p.product_status='active' AND p.stock_quantity<=p.low_stock_threshold ORDER BY p.stock_quantity ASC")->fetchAll();}
        elseif($type==='cashier'){$stmt=$pdo->prepare("SELECT u.full_name name,COUNT(p.id) orders,COALESCE(SUM(CASE WHEN p.id IS NOT NULL THEN o.total_amount ELSE 0 END),0) revenue FROM users u LEFT JOIN orders o ON o.cashier_id=u.id AND o.created_at BETWEEN ? AND ? AND o.order_status IN ('Delivered','Completed') LEFT JOIN payments p ON p.order_id=o.id AND p.payment_status='paid' WHERE u.role IN ('admin','cashier') GROUP BY u.id,u.full_name ORDER BY revenue DESC");$stmt->execute([$start,$end]);$rows=$stmt->fetchAll();}
        elseif($type==='attendance'){$stmt=$pdo->prepare('SELECT u.full_name name,a.shift_date date,a.time_in timeIn,a.time_out timeOut,a.status,TIMESTAMPDIFF(MINUTE,a.time_in,a.time_out)/60 hours FROM attendance a JOIN users u ON u.id=a.cashier_id WHERE a.shift_date BETWEEN DATE(?) AND DATE(?) ORDER BY a.shift_date DESC');$stmt->execute([$start,$end]);$rows=$stmt->fetchAll();}
        elseif($type==='promotions'){$rows=$pdo->query('SELECT id,title,discount_type type,discount_value value,starts_at startsAt,ends_at endsAt,is_active active FROM promotions ORDER BY id DESC')->fetchAll();$summary['note']='Promotion impact is not linked to individual orders; configured promotions are shown.';}
        respond(['type'=>$type,'from'=>$start,'to'=>$end,'range'=>$range,'summary'=>$summary,'rows'=>$rows,'series'=>$series]);
    }

    public static function forecast(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $horizon = (int)($_GET['horizon'] ?? 30);
        if (!in_array($horizon, [7, 14, 30, 90], true)) fail(422, 'Choose a valid forecast period.');
        respond(ForecastReportModel::get($pdo, $horizon));
    }
}
