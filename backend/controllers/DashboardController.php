<?php
declare(strict_types=1);

/** Database-backed Admin dashboard aggregates and sales insights. */
final class DashboardController
{
    private const RECOGNIZED_SALE = "o.order_status IN ('Delivered','Completed') AND EXISTS (SELECT 1 FROM payments pay WHERE pay.order_id=o.id AND pay.payment_status='paid')";

    public static function get(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);

        $queryRange = strtolower(trim((string)($_GET['range'] ?? 'month')));
        $range = in_array($queryRange, ['today','week','month','year','all','custom'], true) ? $queryRange : 'month';
        [$start, $end] = ReportModel::rangeBounds($range, (string)($_GET['from'] ?? ''), (string)($_GET['to'] ?? ''));
        [$prevStart, $prevEnd] = ReportModel::previousBounds($start, $end);
        $days = (new DateTimeImmutable($start))->diff(new DateTimeImmutable($end))->days ?? 0;
        $bucket = match ($range) {
            'today' => 'hour',
            'year', 'all' => 'month',
            'custom' => $days > 62 ? 'month' : 'day',
            default => 'day',
        };

        $current = ReportModel::salesTotals($pdo, $start, $end);
        $previous = ReportModel::salesTotals($pdo, $prevStart, $prevEnd);
        [$allStart, $allEnd] = ReportModel::rangeBounds('all');
        $allTime = ReportModel::salesTotals($pdo, $allStart, $allEnd);
        $expenseTotal = (float)$pdo->query('SELECT COALESCE(SUM(amount),0) FROM expenses')->fetchColumn();
        $netProfit = round($allTime['revenue'] - $expenseTotal, 2);

        $bestStmt = $pdo->prepare(
            "SELECT p.product_code id,p.name,p.image_path image,oi.product_id,
                    SUM(oi.quantity) quantity,ROUND(SUM(oi.subtotal),2) revenue
             FROM order_items oi
             JOIN orders o ON o.id=oi.order_id
             JOIN products p ON p.id=oi.product_id
             WHERE o.created_at BETWEEN ? AND ? AND " . self::RECOGNIZED_SALE . "
             GROUP BY oi.product_id,p.product_code,p.name,p.image_path
             ORDER BY quantity DESC,revenue DESC,p.name ASC LIMIT 6"
        );
        $bestStmt->execute([$start, $end]);
        $best = $bestStmt->fetchAll();

        $peakDayStmt = $pdo->prepare(
            "SELECT DATE_FORMAT(o.created_at,'%Y-%m-%d') label,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue
             FROM orders o WHERE o.created_at BETWEEN ? AND ? AND " . self::RECOGNIZED_SALE . "
             GROUP BY DATE(o.created_at) ORDER BY revenue DESC,label ASC LIMIT 1"
        );
        $peakDayStmt->execute([$start, $end]);
        $peakDay = $peakDayStmt->fetch() ?: null;

        $peakHourStmt = $pdo->prepare(
            "SELECT HOUR(o.created_at) hour,COUNT(*) orders,ROUND(SUM(o.total_amount),2) revenue
             FROM orders o WHERE o.created_at BETWEEN ? AND ? AND " . self::RECOGNIZED_SALE . "
             GROUP BY HOUR(o.created_at) ORDER BY revenue DESC,hour ASC LIMIT 1"
        );
        $peakHourStmt->execute([$start, $end]);
        $peakHour = $peakHourStmt->fetch() ?: null;

        $series = ReportModel::salesSeries($pdo, $start, $end, $bucket);
        $forecastEnd = (new DateTimeImmutable('today'))->modify('-1 second');
        $forecastStart = $forecastEnd->modify('-6 days')->setTime(0, 0, 0);
        $forecastSeries = ReportModel::salesSeries(
            $pdo,
            $forecastStart->format('Y-m-d H:i:s'),
            $forecastEnd->format('Y-m-d H:i:s'),
            'day'
        );
        $forecastRevenue = array_sum(array_column($forecastSeries, 'revenue'));
        $activeForecastDays = count(array_filter($forecastSeries, static fn(array $day): bool => (float)$day['revenue'] > 0));
        $forecast = $activeForecastDays >= 3
            ? [
                'averageDailyRevenue' => round($forecastRevenue / 7, 2),
                'nextSevenDaysRevenue' => round($forecastRevenue, 2),
                'message' => 'Based on the average of the last 7 complete days.',
            ]
            : [
                'averageDailyRevenue' => null,
                'nextSevenDaysRevenue' => null,
                'message' => 'Not enough recent sales history for a meaningful 7-day forecast yet.',
            ];

        $growth = $previous['revenue'] > 0
            ? round((($current['revenue'] - $previous['revenue']) / $previous['revenue']) * 100, 1)
            : null;
        $trend = self::trendMessage($series);
        $recentStmt = $pdo->prepare(
            "SELECT o.order_number id,o.customer_name customer,o.channel,o.total_amount total,o.order_status status,o.created_at createdAt
             FROM orders o WHERE " . self::RECOGNIZED_SALE . " ORDER BY o.created_at DESC LIMIT 6"
        );
        $recentStmt->execute();
        $recent = $recentStmt->fetchAll();

        respond([
            'range' => $range,
            'bucket' => $bucket,
            'from' => $start,
            'to' => $end,
            'stats' => [
                'revenue' => $allTime['revenue'],
                'orders' => $allTime['orders'],
                'expenses' => round($expenseTotal, 2),
                'netProfit' => $netProfit,
                'averageOrderValue' => $current['orders'] > 0 ? round($current['revenue'] / $current['orders'], 2) : 0,
                'periodRevenue' => $current['revenue'],
                'periodOrders' => $current['orders'],
                'previousRevenue' => $previous['revenue'],
                'previousOrders' => $previous['orders'],
                'growthPercent' => $growth,
            ],
            'series' => $series,
            'insights' => [
                'bestSeller' => isset($best[0]) ? [
                    'name' => (string)$best[0]['name'],
                    'quantity' => (int)$best[0]['quantity'],
                    'revenue' => round((float)$best[0]['revenue'], 2),
                ] : null,
                'peakDay' => $peakDay ? [
                    'label' => (string)$peakDay['label'],
                    'orders' => (int)$peakDay['orders'],
                    'revenue' => round((float)$peakDay['revenue'], 2),
                ] : null,
                'peakHour' => $peakHour ? [
                    'label' => sprintf('%02d:00–%02d:00', (int)$peakHour['hour'], ((int)$peakHour['hour'] + 1) % 24),
                    'orders' => (int)$peakHour['orders'],
                    'revenue' => round((float)$peakHour['revenue'], 2),
                ] : null,
                'trend' => $trend,
                'forecast' => $forecast,
            ],
            'recentOrders' => $recent,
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
