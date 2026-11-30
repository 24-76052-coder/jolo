<?php
declare(strict_types=1);

/**
 * Friendly forecasts built only from real, paid completed sales and current
 * stock. The model deliberately avoids accuracy scores: every estimate is
 * labelled and its simple calculation is returned to the client.
 */
final class ForecastReportModel
{
    private const PAID_SALE = "o.order_status IN ('Delivered','Completed') AND pay.payment_status='paid'";

    private static function rows(PDO $pdo, string $sql, array $params = []): array
    {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    private static function totals(PDO $pdo, string $start, string $end): array
    {
        $row = self::rows(
            $pdo,
            'SELECT COUNT(*) orders,COALESCE(SUM(o.total_amount),0) revenue,COUNT(DISTINCT DATE(o.created_at)) salesDays FROM orders o JOIN payments pay ON pay.order_id=o.id WHERE '.self::PAID_SALE.' AND o.created_at BETWEEN ? AND ?',
            [$start, $end]
        )[0] ?? [];
        return [
            'orders' => (int)($row['orders'] ?? 0),
            'revenue' => round((float)($row['revenue'] ?? 0), 2),
            'salesDays' => (int)($row['salesDays'] ?? 0),
        ];
    }

    private static function clamp(float $value, float $min, float $max): float
    {
        return max($min, min($max, $value));
    }

    private static function trendFactor(float $recentPerDay, float $priorPerDay): array
    {
        if ($recentPerDay <= 0 || $priorPerDay <= 0) {
            return ['factor' => 1.0, 'adjusted' => false];
        }
        return ['factor' => self::clamp($recentPerDay / $priorPerDay, 0.75, 1.25), 'adjusted' => true];
    }

    private static function productRows(PDO $pdo, string $recentStart, string $recentEnd, string $priorStart, string $priorEnd): array
    {
        $sql = "SELECT p.id,p.product_code code,p.name,p.stock_quantity stock,p.low_stock_threshold threshold,
            COALESCE(r.units,0) recentUnits,COALESCE(r.revenue,0) recentRevenue,
            COALESCE(q.units,0) priorUnits,COALESCE(q.revenue,0) priorRevenue
            FROM products p
            LEFT JOIN (SELECT oi.product_id,SUM(oi.quantity) units,SUM(oi.subtotal) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY oi.product_id) r ON r.product_id=p.id
            LEFT JOIN (SELECT oi.product_id,SUM(oi.quantity) units,SUM(oi.subtotal) revenue FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN payments pay ON pay.order_id=o.id WHERE ".self::PAID_SALE." AND o.created_at BETWEEN ? AND ? GROUP BY oi.product_id) q ON q.product_id=p.id
            WHERE p.product_status='active'
            ORDER BY recentUnits DESC,priorUnits DESC,p.name ASC";
        $rows = self::rows($pdo, $sql, [$recentStart, $recentEnd, $priorStart, $priorEnd]);
        return array_map(static function (array $row): array {
            return [
                'id' => (string)$row['id'],
                'code' => (string)$row['code'],
                'name' => (string)$row['name'],
                'stock' => (int)$row['stock'],
                'threshold' => (int)$row['threshold'],
                'recentUnits' => (int)$row['recentUnits'],
                'recentRevenue' => round((float)$row['recentRevenue'], 2),
                'priorUnits' => (int)$row['priorUnits'],
                'priorRevenue' => round((float)$row['priorRevenue'], 2),
            ];
        }, $rows);
    }

    private static function intervals(int $horizonDays, float $dailyRevenue, float $dailyOrders): array
    {
        if ($horizonDays <= 7) {
            $buckets = [['label' => 'Next 3 days', 'days' => 3], ['label' => 'Rest of the week', 'days' => $horizonDays - 3]];
        } elseif ($horizonDays <= 14) {
            $buckets = [['label' => 'Next 7 days', 'days' => 7], ['label' => 'Following 7 days', 'days' => $horizonDays - 7]];
        } elseif ($horizonDays <= 30) {
            $buckets = [];
            $remaining = $horizonDays;
            $index = 1;
            while ($remaining > 0) {
                $days = min(7, $remaining);
                $buckets[] = ['label' => 'Week '.$index, 'days' => $days];
                $remaining -= $days;
                $index++;
            }
        } else {
            $buckets = [
                ['label' => 'Next month', 'days' => 30],
                ['label' => 'Month two', 'days' => 30],
                ['label' => 'Month three', 'days' => $horizonDays - 60],
            ];
        }
        return array_map(static fn(array $bucket): array => [
            'label' => $bucket['label'],
            'days' => $bucket['days'],
            'revenue' => round($dailyRevenue * $bucket['days'], 2),
            'orders' => (int)round($dailyOrders * $bucket['days']),
        ], array_values(array_filter($buckets, static fn(array $bucket): bool => $bucket['days'] > 0)));
    }

    public static function get(PDO $pdo, int $horizonDays): array
    {
        $horizonDays = in_array($horizonDays, [7, 14, 30, 90], true) ? $horizonDays : 30;
        $labels = [7 => 'Next 7 days', 14 => 'Next 14 days', 30 => 'Next 30 days', 90 => 'Next 3 months'];
        $today = new DateTimeImmutable('today');
        $historyDays = min(90, max(30, $horizonDays * 2));
        $recentDays = intdiv($historyDays, 2);
        $priorDays = $historyDays - $recentDays;

        $historyStart = $today->modify('-'.$historyDays.' days')->format('Y-m-d 00:00:00');
        $historyEnd = $today->modify('-1 second')->format('Y-m-d 23:59:59');
        $recentStart = $today->modify('-'.$recentDays.' days')->format('Y-m-d 00:00:00');
        $priorEnd = (new DateTimeImmutable($recentStart))->modify('-1 second')->format('Y-m-d 23:59:59');

        $all = self::totals($pdo, $historyStart, $historyEnd);
        $recent = self::totals($pdo, $recentStart, $historyEnd);
        $prior = self::totals($pdo, $historyStart, $priorEnd);

        $revenueTrend = self::trendFactor($recent['revenue'] / $recentDays, $prior['revenue'] / $priorDays);
        $ordersTrend = self::trendFactor($recent['orders'] / $recentDays, $prior['orders'] / $priorDays);
        $enough = $all['orders'] >= 5 && $all['salesDays'] >= 3;

        $dailyRevenue = $all['revenue'] / $historyDays;
        $dailyOrders = $all['orders'] / $historyDays;
        $estimatedRevenue = $enough ? round($dailyRevenue * $revenueTrend['factor'] * $horizonDays, 2) : null;
        $estimatedOrders = $enough ? (int)round($dailyOrders * $ordersTrend['factor'] * $horizonDays) : null;

        $products = self::productRows($pdo, $recentStart, $historyEnd, $historyStart, $priorEnd);
        $recentUnitsTotal = array_sum(array_column($products, 'recentUnits'));
        $priorUnitsTotal = array_sum(array_column($products, 'priorUnits'));
        $productTrendReady = $enough && $priorUnitsTotal >= 2 && $recentUnitsTotal >= 2;

        $sellMore = [];
        $sellLess = [];
        $demand = [];
        $restock = [];
        $productSalesTotal = max(0.0, (float)array_sum(array_column($products, 'recentRevenue')));

        foreach ($products as $product) {
            $recentUnits = (int)$product['recentUnits'];
            $priorUnits = (int)$product['priorUnits'];
            $change = $recentUnits - $priorUnits;
            $base = [
                'code' => $product['code'],
                'name' => $product['name'],
                'recentUnits' => $recentUnits,
                'priorUnits' => $priorUnits,
                'changeUnits' => $change,
            ];
            if ($productTrendReady && $change > 0 && $recentUnits >= 2) {
                $sellMore[] = $base;
            }
            if ($productTrendReady && $change < 0 && $priorUnits >= 2) {
                $sellLess[] = $base;
            }

            $velocity = $recentUnits / $recentDays;
            $expectedUnits = $enough && $recentUnits > 0 ? (int)ceil($velocity * $horizonDays) : 0;
            $daysCover = $velocity > 0 ? (int)floor($product['stock'] / $velocity) : null;
            $demand[] = [
                'code' => $product['code'],
                'name' => $product['name'],
                'stock' => $product['stock'],
                'recentUnits' => $recentUnits,
                'perDay' => round($velocity, 2),
                'expectedUnits' => $expectedUnits,
                'daysCover' => $daysCover,
            ];

            $reasons = [];
            if ($product['stock'] <= $product['threshold']) {
                $reasons[] = 'Stock is low right now.';
            }
            if ($expectedUnits > 0 && $product['stock'] <= $expectedUnits) {
                $reasons[] = 'At the recent selling pace, stock may not last through the selected period.';
            }
            if ($reasons) {
                $restock[] = [
                    'code' => $product['code'],
                    'name' => $product['name'],
                    'stock' => $product['stock'],
                    'threshold' => $product['threshold'],
                    'expectedUnits' => $expectedUnits,
                    'daysCover' => $daysCover,
                    'reason' => implode(' ', $reasons),
                ];
            }
        }

        usort($sellMore, static fn(array $a, array $b): int => $b['changeUnits'] <=> $a['changeUnits']);
        usort($sellLess, static fn(array $a, array $b): int => $a['changeUnits'] <=> $b['changeUnits']);
        usort($demand, static fn(array $a, array $b): int => $b['expectedUnits'] <=> $a['expectedUnits']);
        usort($restock, static fn(array $a, array $b): int => $a['stock'] <=> $b['stock']);

        $productRevenue = [];
        if ($enough && $estimatedRevenue !== null && $productSalesTotal > 0) {
            foreach ($products as $product) {
                if ($product['recentRevenue'] <= 0) continue;
                $productRevenue[] = [
                    'label' => $product['name'],
                    'revenue' => round($estimatedRevenue * ($product['recentRevenue'] / $productSalesTotal), 2),
                ];
            }
            usort($productRevenue, static fn(array $a, array $b): int => $b['revenue'] <=> $a['revenue']);
            $productRevenue = array_slice($productRevenue, 0, 8);
        }

        $forecastDailyRevenue = $enough ? $dailyRevenue * $revenueTrend['factor'] : 0.0;
        $forecastDailyOrders = $enough ? $dailyOrders * $ordersTrend['factor'] : 0.0;
        $intervals = self::intervals($horizonDays, $forecastDailyRevenue, $forecastDailyOrders);

        $points = [
            'Uses paid orders marked Delivered or Completed from the last '.$historyDays.' complete days.',
            'Today is excluded because the day is still in progress.',
        ];
        if ($enough) {
            $points[] = $revenueTrend['adjusted'] || $ordersTrend['adjusted']
                ? 'The average daily pace is gently adjusted when recent sales are higher or lower than earlier sales.'
                : 'Recent and earlier sales were similar, so the average daily pace is used without an adjustment.';
            $points[] = 'Estimates are a planning guide, not a promise. No accuracy score is shown.';
        } else {
            $points[] = 'There are not enough paid completed sales yet, so no numbers are estimated.';
        }

        $recommendations = [];
        if (!$enough) {
            $recommendations[] = 'Record at least a few paid completed sales so estimates can be calculated from your own shop history.';
        } else {
            if ($restock) {
                $recommendations[] = 'Check stock for '.count($restock).' product'.(count($restock) === 1 ? '' : 's').' listed below before they may run out.';
            }
            if ($sellMore) {
                $recommendations[] = 'Keep enough stock of '.$sellMore[0]['name'].'; it has been selling faster than before.';
            }
            if (!$restock && !$sellMore) {
                $recommendations[] = 'No stock concern stands out from the recent sales pattern. Keep reviewing as new sales arrive.';
            }
        }

        return [
            'type' => 'forecast',
            'view' => 'predictive',
            'horizonDays' => $horizonDays,
            'horizonLabel' => $labels[$horizonDays],
            'from' => $today->format('Y-m-d'),
            'to' => $today->modify('+'.($horizonDays - 1).' days')->format('Y-m-d'),
            'generatedAt' => date('Y-m-d H:i:s'),
            'summary' => [
                'revenue' => $estimatedRevenue,
                'orders' => $estimatedOrders,
                'averageOrder' => $estimatedOrders && $estimatedRevenue !== null ? round($estimatedRevenue / $estimatedOrders, 2) : null,
                'sellMoreCount' => count($sellMore),
                'sellLessCount' => count($sellLess),
                'restockCount' => count($restock),
                'demandUnits' => array_sum(array_column($demand, 'expectedUnits')),
                'enoughData' => $enough,
                'historyDays' => $historyDays,
                'salesDays' => $all['salesDays'],
                'paidOrders' => $all['orders'],
                'recentRevenue' => $recent['revenue'],
                'priorRevenue' => $prior['revenue'],
            ],
            'method' => [
                'headline' => 'How these estimates are made',
                'points' => $points,
            ],
            'rows' => array_merge($sellMore, $sellLess, $demand, $restock),
            'series' => $intervals,
            'charts' => [
                'intervals' => $intervals,
                'productRevenue' => $productRevenue,
            ],
            'breakdowns' => [
                'sellMore' => $sellMore,
                'sellLess' => $sellLess,
                'restock' => $restock,
                'demand' => $demand,
                'productRevenue' => $productRevenue,
            ],
            'recommendations' => $recommendations,
        ];
    }
}
