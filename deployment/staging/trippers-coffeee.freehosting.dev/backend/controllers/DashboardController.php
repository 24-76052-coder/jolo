<?php
declare(strict_types=1);

/**
 * Database-backed administrator dashboard aggregates.
 *
 * Returns the financial picture (income, expenses, profit, inventory value,
 * reports preview) plus today's sales, queue counts, stock alerts, payments,
 * and recent transactions for the admin panel.
 */
final class DashboardController
{
    private const PAID_SALE = "o.order_status IN ('Delivered','Completed') AND EXISTS (SELECT 1 FROM payments pay WHERE pay.order_id=o.id AND pay.payment_status='paid')";
    private const ACTIVE_STATUSES = ['New', 'Confirmed', 'Preparing', 'Ready for Pickup', 'Out for Delivery'];

    public static function get(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user = require_user(['admin']);
        $role = (string)$user['role'];
        $isAdmin = $role === 'admin';

        $queryRange = strtolower(trim((string)($_GET['range'] ?? 'month')));
        $range = in_array($queryRange, ['today', 'week', 'month', 'year', 'all', 'custom'], true) ? $queryRange : 'month';
        [$start, $end] = ReportModel::rangeBounds($range, (string)($_GET['from'] ?? ''), (string)($_GET['to'] ?? ''));
        [$prevStart, $prevEnd] = ReportModel::previousBounds($start, $end);
        $days = (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days ?? 0;
        $bucket = match ($range) {
            'today' => 'hour',
            'year', 'all' => 'month',
            'custom' => $days > 62 ? 'month' : 'day',
            default => 'day',
        };

        // ---- Recognised sales for the selected period and all time ----
        $current = ReportModel::salesTotals($pdo, $start, $end);
        $previous = ReportModel::salesTotals($pdo, $prevStart, $prevEnd);
        [$allStart, $allEnd] = ReportModel::rangeBounds('all');
        $allTime = ReportModel::salesTotals($pdo, $allStart, $allEnd);
        [$todayStart, $todayEnd] = ReportModel::rangeBounds('today');
        $today = ReportModel::salesTotals($pdo, $todayStart, $todayEnd);

        $growth = $previous['revenue'] > 0
            ? round((($current['revenue'] - $previous['revenue']) / $previous['revenue']) * 100, 1)
            : null;
        $averageOrder = $current['orders'] > 0 ? round($current['revenue'] / $current['orders'], 2) : 0.0;

        // ---- Store-wide counters (safe for both roles) ----
        $totalSales = (float)$pdo->query("SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE order_status <> 'Cancelled'")->fetchColumn();
        $totalOrders = (int)$pdo->query('SELECT COUNT(*) FROM orders')->fetchColumn();
        $totalProducts = (int)$pdo->query("SELECT COUNT(*) FROM products WHERE product_status='active'")->fetchColumn();
        $totalCustomers = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role='customer'")->fetchColumn();
        $inventory = $pdo->query(
            "SELECT COUNT(*) total,
                    COALESCE(SUM(stock_quantity),0) totalUnits,
                    SUM(stock_quantity > 0 AND availability=1) available,
                    SUM(stock_quantity > 0 AND stock_quantity <= low_stock_threshold) lowStock,
                    SUM(stock_quantity = 0) outOfStock,
                    SUM(stock_quantity <= low_stock_threshold) atOrBelow,
                    COALESCE(SUM(cost * stock_quantity),0) value
             FROM products WHERE product_status='active'"
        )->fetch() ?: [];
        $inventoryValue = (float)($inventory['value'] ?? 0);

        $activePlaceholders = implode(',', array_fill(0, count(self::ACTIVE_STATUSES), '?'));
        $pendingStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE order_status IN ($activePlaceholders)");
        $pendingStmt->execute(self::ACTIVE_STATUSES);
        $pendingOrders = (int)$pendingStmt->fetchColumn();

        $completedStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE order_status IN ('Delivered','Completed') AND created_at BETWEEN ? AND ?");
        $completedStmt->execute([$todayStart, $todayEnd]);
        $completedToday = (int)$completedStmt->fetchColumn();

        // ---- Admin-only financial figures ----
        $expenseTotal = 0.0;
        $netProfit = 0.0;
        $periodExpenseTotal = 0.0;
        $expenseCategories = [];
        $expenseRecords = [];
        if ($isAdmin) {
            $expenseTotal = (float)$pdo->query('SELECT COALESCE(SUM(amount),0) FROM expenses')->fetchColumn();
            $netProfit = round($allTime['revenue'] - $expenseTotal, 2);
            $periodExpenseTotal = FinanceModel::totals($pdo, $start, $end)['expenses'];
            $expenseCategories = FinanceModel::categoryTotals($pdo, $start, $end);
            $expenseRecords = array_slice(FinanceModel::expenseRows($pdo, $start, $end), 0, 6);
        }

        // ---- Sales series for the chart ----
        $series = ReportModel::salesSeries($pdo, $start, $end, $bucket);

        // ---- Payment breakdown (Cash, GCash, Maya, Card only) ----
        $payments = FinanceModel::paymentTotals($pdo, $start, $end);
        $trackedMethods = ['Cash', 'GCash', 'Maya', 'Card'];
        $paymentTotal = 0.0;
        foreach ($payments as $payment) {
            if (in_array($payment['method'], $trackedMethods, true)) $paymentTotal += (float)$payment['amount'];
        }
        $paymentBreakdown = [];
        foreach ($payments as $payment) {
            if (!in_array($payment['method'], $trackedMethods, true)) continue;
            $amount = (float)$payment['amount'];
            $paymentBreakdown[] = [
                'method' => (string)$payment['method'],
                'sales' => (int)$payment['sales'],
                'amount' => round($amount, 2),
                'percent' => $paymentTotal > 0 ? round(($amount / $paymentTotal) * 100, 1) : 0.0,
            ];
        }
        usort($paymentBreakdown, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);

        // ---- Best sellers in the selected period ----
        $bestStmt = $pdo->prepare(
            "SELECT p.product_code id,p.name,p.image_path image,p.emoji,oi.product_id,
                    SUM(oi.quantity) quantity,ROUND(SUM(oi.subtotal),2) revenue
             FROM order_items oi
             JOIN orders o ON o.id=oi.order_id
             JOIN products p ON p.id=oi.product_id
             WHERE o.created_at BETWEEN ? AND ? AND " . self::PAID_SALE . "
             GROUP BY oi.product_id,p.product_code,p.name,p.image_path,p.emoji
             ORDER BY quantity DESC,revenue DESC,p.name ASC LIMIT 8"
        );
        $bestStmt->execute([$start, $end]);
        $mapProducts = static fn(array $rows): array => array_map(static fn(array $row): array => [
            'id' => (string)$row['id'],
            'name' => (string)$row['name'],
            'image' => $row['image'] !== null ? (string)$row['image'] : '',
            'emoji' => (string)($row['emoji'] ?? ''),
            'quantity' => (int)$row['quantity'],
            'revenue' => round((float)$row['revenue'], 2),
        ], $rows);
        $bestSellers = $mapProducts($bestStmt->fetchAll());

        // ---- Popular right now: rolling 30-day window, independent of the range ----
        $popularStmt = $pdo->prepare(
            "SELECT p.product_code id,p.name,p.image_path image,p.emoji,oi.product_id,
                    SUM(oi.quantity) quantity,ROUND(SUM(oi.subtotal),2) revenue
             FROM order_items oi
             JOIN orders o ON o.id=oi.order_id
             JOIN products p ON p.id=oi.product_id
             WHERE o.created_at BETWEEN ? AND ? AND " . self::PAID_SALE . "
             GROUP BY oi.product_id,p.product_code,p.name,p.image_path,p.emoji
             ORDER BY quantity DESC,revenue DESC,p.name ASC LIMIT 8"
        );
        $popularEnd = (new DateTimeImmutable('today'))->modify('+1 day')->setTime(0, 0, 0)->modify('-1 second');
        $popularStart = $popularEnd->modify('-29 days')->setTime(0, 0, 0);
        $popularStmt->execute([$popularStart->format('Y-m-d H:i:s'), $popularEnd->format('Y-m-d H:i:s')]);
        $popularProducts = $mapProducts($popularStmt->fetchAll());
        if (!$popularProducts) $popularProducts = $bestSellers;

        // ---- Category mix by recognised revenue ----
        $categoryStmt = $pdo->prepare(
            "SELECT c.name category,
                    COALESCE(SUM(oi.quantity),0) quantity,
                    COALESCE(SUM(oi.subtotal),0) revenue
             FROM order_items oi
             JOIN orders o ON o.id=oi.order_id
             JOIN products p ON p.id=oi.product_id
             JOIN categories c ON c.id=p.category_id
             WHERE o.created_at BETWEEN ? AND ? AND " . self::PAID_SALE . "
             GROUP BY c.id,c.name
             ORDER BY revenue DESC,c.name ASC"
        );
        $categoryStmt->execute([$start, $end]);
        $categoryRows = $categoryStmt->fetchAll();
        $categoryRevenue = 0.0;
        foreach ($categoryRows as $row) $categoryRevenue += (float)$row['revenue'];
        $categorySales = array_map(static fn(array $row): array => [
            'category' => (string)$row['category'],
            'quantity' => (int)$row['quantity'],
            'revenue' => round((float)$row['revenue'], 2),
            'percent' => $categoryRevenue > 0 ? round(((float)$row['revenue'] / $categoryRevenue) * 100, 1) : 0.0,
        ], $categoryRows);

        // ---- Low-stock products ----
        $lowStockStmt = $pdo->query(
            "SELECT p.id,p.product_code code,p.name,p.image_path image,p.emoji,
                    p.stock_quantity stock,p.low_stock_threshold threshold,
                    CASE WHEN p.stock_quantity=0 THEN 'Out of stock' ELSE 'Low stock' END status
             FROM products p
             WHERE p.product_status='active' AND p.stock_quantity <= p.low_stock_threshold
             ORDER BY p.stock_quantity ASC,p.name ASC LIMIT 8"
        );
        $lowStockProducts = array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'code' => (string)$row['code'],
            'name' => (string)$row['name'],
            'image' => $row['image'] !== null ? (string)$row['image'] : '',
            'emoji' => (string)($row['emoji'] ?? ''),
            'stock' => (int)$row['stock'],
            'threshold' => (int)$row['threshold'],
            'status' => (string)$row['status'],
        ], $lowStockStmt->fetchAll());

        // ---- Recent transactions: server-side search + pagination ----
        $search = trim((string)($_GET['search'] ?? ''));
        if (mb_strlen($search) > 80) $search = mb_substr($search, 0, 80);
        $page = max(1, (int)($_GET['page'] ?? 1));
        $perPage = (int)($_GET['per_page'] ?? 8);
        $perPage = max(5, min(50, $perPage));
        $where = '1=1';
        $params = [];
        if ($search !== '') {
            $like = '%' . $search . '%';
            $where .= ' AND (o.order_number LIKE ? OR o.customer_name LIKE ? OR o.order_status LIKE ? OR p.payment_method LIKE ?)';
            $params = [$like, $like, $like, $like];
        }
        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE $where");
        $countStmt->execute($params);
        $transactionTotal = (int)$countStmt->fetchColumn();
        $pages = max(1, (int)ceil($transactionTotal / $perPage));
        if ($page > $pages) $page = $pages;
        $offset = ($page - 1) * $perPage;
        $recentStmt = $pdo->prepare(
            "SELECT o.order_number id,o.customer_name customer,o.created_at createdAt,o.channel,
                    CASE LOWER(TRIM(COALESCE(p.payment_method,'')))
                      WHEN 'cash' THEN 'Cash' WHEN 'gcash' THEN 'GCash'
                      WHEN 'maya' THEN 'Maya' WHEN 'card' THEN 'Card'
                      WHEN '' THEN '—' ELSE 'Other'
                    END method,
                    o.total_amount total,o.order_status status
             FROM orders o
             LEFT JOIN payments p ON p.order_id=o.id
             WHERE $where
             ORDER BY o.created_at DESC,o.id DESC
             LIMIT $perPage OFFSET $offset"
        );
        $recentStmt->execute($params);
        $recent = array_map(static fn(array $row): array => [
            'id' => (string)$row['id'],
            'customer' => (string)$row['customer'],
            'createdAt' => (string)$row['createdAt'],
            'channel' => (string)$row['channel'],
            'method' => (string)$row['method'],
            'total' => round((float)$row['total'], 2),
            'status' => (string)$row['status'],
        ], $recentStmt->fetchAll());

        // ---- Admin insights and report preview ----
        $insights = null;
        $salesPeriods = null;
        if ($isAdmin) {
            $peakDayStmt = $pdo->prepare(
                "SELECT DATE_FORMAT(o.created_at,'%Y-%m-%d') label,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue
                 FROM orders o WHERE o.created_at BETWEEN ? AND ? AND " . self::PAID_SALE . "
                 GROUP BY DATE(o.created_at) ORDER BY revenue DESC,label ASC LIMIT 1"
            );
            $peakDayStmt->execute([$start, $end]);
            $peakDay = $peakDayStmt->fetch() ?: null;

            $peakHourStmt = $pdo->prepare(
                "SELECT HOUR(o.created_at) hour,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue
                 FROM orders o WHERE o.created_at BETWEEN ? AND ? AND " . self::PAID_SALE . "
                 GROUP BY HOUR(o.created_at) ORDER BY revenue DESC,hour ASC LIMIT 1"
            );
            $peakHourStmt->execute([$start, $end]);
            $peakHour = $peakHourStmt->fetch() ?: null;

            $salesPeriods = [];
            foreach (['daily' => 'today', 'weekly' => 'week', 'monthly' => 'month', 'yearly' => 'year'] as $label => $periodRange) {
                [$periodStart, $periodEnd] = ReportModel::rangeBounds($periodRange);
                $periodTotals = ReportModel::salesTotals($pdo, $periodStart, $periodEnd);
                $salesPeriods[$label] = ['revenue' => $periodTotals['revenue'], 'orders' => $periodTotals['orders']];
            }

            $forecastEnd = (new DateTimeImmutable('today'))->modify('-1 second');
            $forecastStart = $forecastEnd->modify('-6 days')->setTime(0, 0, 0);
            $forecastSeries = ReportModel::salesSeries($pdo, $forecastStart->format('Y-m-d H:i:s'), $forecastEnd->format('Y-m-d H:i:s'), 'day');
            $forecastRevenue = array_sum(array_column($forecastSeries, 'revenue'));
            $activeForecastDays = count(array_filter($forecastSeries, static fn(array $day): bool => (float)$day['revenue'] > 0));
            $forecast = $activeForecastDays >= 3
                ? ['averageDailyRevenue' => round($forecastRevenue / 7, 2), 'nextSevenDaysRevenue' => round($forecastRevenue, 2), 'message' => 'Based on the average of the last 7 complete days.']
                : ['averageDailyRevenue' => null, 'nextSevenDaysRevenue' => null, 'message' => 'Not enough recent sales history for a meaningful 7-day forecast yet.'];

            $insights = [
                'bestSeller' => $bestSellers[0] ?? null,
                'peakDay' => $peakDay ? ['label' => (string)$peakDay['label'], 'orders' => (int)$peakDay['orders'], 'revenue' => round((float)$peakDay['revenue'], 2)] : null,
                'peakHour' => $peakHour ? ['label' => sprintf('%02d:00–%02d:00', (int)$peakHour['hour'], ((int)$peakHour['hour'] + 1) % 24), 'orders' => (int)$peakHour['orders'], 'revenue' => round((float)$peakHour['revenue'], 2)] : null,
                'trend' => self::trendMessage($series),
                'forecast' => $forecast,
            ];
        }

        $stats = [
            'totalSales' => round($totalSales, 2),
            'totalIncome' => round($allTime['revenue'], 2),
            'totalProducts' => $totalProducts,
            'inventoryValue' => round($inventoryValue, 2),
            'totalOrders' => $totalOrders,
            'totalCustomers' => $totalCustomers,
            'pending' => $pendingOrders,
            'lowStock' => (int)($inventory['atOrBelow'] ?? 0),
            'lowStockItems' => (int)($inventory['atOrBelow'] ?? 0),
            'availableProducts' => (int)($inventory['available'] ?? 0),
            'todaySales' => round($today['revenue'], 2),
            'todayTransactions' => $today['orders'],
            'completedOrders' => $completedToday,
            'pendingOrders' => $pendingOrders,
            'periodRevenue' => round($current['revenue'], 2),
            'periodOrders' => $current['orders'],
            'periodOnlineRevenue' => round($current['online'], 2),
            'periodPosRevenue' => round($current['pos'], 2),
            'previousRevenue' => round($previous['revenue'], 2),
            'previousOrders' => $previous['orders'],
            'growthPercent' => $growth,
            'averageOrderValue' => $averageOrder,
        ];
        if ($isAdmin) {
            $stats['totalExpenses'] = round($expenseTotal, 2);
            $stats['netProfit'] = $netProfit;
            $stats['periodExpenses'] = round($periodExpenseTotal, 2);
            $stats['periodNetProfit'] = round($current['revenue'] - $periodExpenseTotal, 2);
        }

        respond([
            'role' => $role,
            'range' => $range,
            'bucket' => $bucket,
            'from' => $start,
            'to' => $end,
            'generatedAt' => date('c'),
            'stats' => $stats,
            'series' => $series,
            'paymentBreakdown' => $paymentBreakdown,
            'bestSellers' => $bestSellers,
            'popularProducts' => $popularProducts,
            'categorySales' => $categorySales,
            'inventory' => [
                'total' => (int)($inventory['total'] ?? 0),
                'totalUnits' => (int)($inventory['totalUnits'] ?? 0),
                'available' => (int)($inventory['available'] ?? 0),
                'lowStock' => (int)($inventory['lowStock'] ?? 0),
                'outOfStock' => (int)($inventory['outOfStock'] ?? 0),
                'atOrBelow' => (int)($inventory['atOrBelow'] ?? 0),
                'value' => round($inventoryValue, 2),
            ],
            'lowStockProducts' => $lowStockProducts,
            'recentOrders' => $recent,
            'pagination' => [
                'page' => $page,
                'perPage' => $perPage,
                'total' => $transactionTotal,
                'pages' => $pages,
                'search' => $search,
            ],
            'expenses' => $isAdmin ? [
                'total' => round($periodExpenseTotal, 2),
                'categories' => $expenseCategories,
                'records' => $expenseRecords,
            ] : null,
            'insights' => $insights,
            'salesPeriods' => $salesPeriods,
            // Backwards-compatible analytics block used by the shell badge.
            'analytics' => [
                'inventory' => [
                    'total' => (int)($inventory['total'] ?? 0),
                    'totalUnits' => (int)($inventory['totalUnits'] ?? 0),
                    'available' => (int)($inventory['available'] ?? 0),
                    'lowStock' => (int)($inventory['lowStock'] ?? 0),
                    'outOfStock' => (int)($inventory['outOfStock'] ?? 0),
                ],
                'income' => $current['revenue'],
                'expenses' => $isAdmin ? $periodExpenseTotal : null,
                'netProfit' => $isAdmin ? round($current['revenue'] - $periodExpenseTotal, 2) : null,
                'expenseCategories' => $isAdmin ? $expenseCategories : [],
                'salesPeriods' => $isAdmin ? $salesPeriods : null,
            ],
        ]);
    }

    private static function trendMessage(array $series): string
    {
        if (count($series) < 2) return 'Not enough sales history in this range to identify a trend.';
        $split = (int)ceil(count($series) / 2);
        $first = array_sum(array_column(array_slice($series, 0, $split), 'revenue'));
        $second = array_sum(array_column(array_slice($series, $split), 'revenue'));
        if ($first <= 0 && $second <= 0) return 'No paid completed sales were recorded in this range.';
        if ($first <= 0) return 'Sales appeared in the latter part of this period.';
        $change = (($second - $first) / $first) * 100;
        if ($change >= 5) return 'Sales are trending up in the latter part of this period.';
        if ($change <= -5) return 'Sales are trending down in the latter part of this period.';
        return 'Sales are broadly steady across this period.';
    }
}
