<?php
declare(strict_types=1);

/** Prepared sales queries shared by the dashboard and Reports Center. */
final class ReportModel
{
    private static function parseDate(string $value): ?DateTimeImmutable
    {
        if ($value === '') return null;
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) fail(422, 'Enter a valid start and end date.');
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
        $errors = DateTimeImmutable::getLastErrors();
        if (!$date || ($errors && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            fail(422, 'Enter a valid start and end date.');
        }
        return $date;
    }

    public static function rangeBounds(string $range, string $from = '', string $to = ''): array
    {
        $now = new DateTimeImmutable('now');
        if ($range === 'custom') {
            $start = self::parseDate($from);
            $end = self::parseDate($to);
            if (!$start || !$end || $start > $end) fail(422, 'Choose a valid start and end date.');
            return [$start->format('Y-m-d 00:00:00'), $end->format('Y-m-d 23:59:59')];
        }
        $map = [
            'today' => ['today', 'now'], 'yesterday' => ['yesterday', 'yesterday'],
            'last7' => ['-6 days', 'now'], 'last30' => ['-29 days', 'now'],
            'this-month' => ['first day of this month', 'now'], 'this-week' => ['monday this week', 'now'],
            'last-month' => ['first day of last month', 'last day of last month'],
            'this-year' => ['January 1', 'now'], 'week' => ['monday this week', 'now'],
            'weekly' => ['monday this week', 'now'], 'month' => ['first day of this month', 'now'],
            'monthly' => ['first day of this month', 'now'], 'daily' => ['today', 'now'],
            'annual' => ['January 1', 'now'], 'year' => ['January 1', 'now'], 'all' => ['2000-01-01', 'now'],
        ];
        [$startExpr, $endExpr] = $map[$range] ?? $map['last30'];
        $start = new DateTimeImmutable($startExpr);
        $end = $endExpr === 'now' ? $now : new DateTimeImmutable($endExpr);
        $endValue = $endExpr === 'now' ? $end->format('Y-m-d H:i:s') : $end->format('Y-m-d 23:59:59');
        return [$start->format('Y-m-d 00:00:00'), $endValue];
    }

    /** Previous contiguous period with the same duration as the selected range. */
    public static function previousBounds(string $start, string $end): array
    {
        $from = new DateTimeImmutable($start);
        $to = new DateTimeImmutable($end);
        $seconds = max(1, $to->getTimestamp() - $from->getTimestamp() + 1);
        $prevEnd = $from->modify('-1 second');
        $prevStart = $prevEnd->modify('-' . ($seconds - 1) . ' seconds');
        return [$prevStart->format('Y-m-d H:i:s'), $prevEnd->format('Y-m-d H:i:s')];
    }

    /**
     * Paid, delivered/completed sales only. Uses EXISTS instead of joining
     * payments so revenue cannot multiply if a database later allows multiple
     * payment rows per order. Zero-sale periods are filled for continuous charts.
     */
    public static function salesSeries(PDO $pdo, string $start, string $end, string $bucket): array
    {
        $bucket = in_array($bucket, ['hour', 'day', 'month'], true) ? $bucket : 'day';
        $format = match ($bucket) {
            'hour' => '%Y-%m-%d %H:00:00',
            'month' => '%Y-%m',
            default => '%Y-%m-%d',
        };
        $stmt = $pdo->prepare(
            "SELECT DATE_FORMAT(o.created_at, ?) label, COUNT(*) orders, COALESCE(SUM(o.total_amount),0) revenue
             FROM orders o
             WHERE o.created_at BETWEEN ? AND ?
               AND o.order_status IN ('Delivered','Completed')
               AND EXISTS (SELECT 1 FROM payments pay WHERE pay.order_id=o.id AND pay.payment_status='paid')
             GROUP BY label ORDER BY label"
        );
        $stmt->execute([$format, $start, $end]);
        $byLabel = [];
        foreach ($stmt->fetchAll() as $row) {
            $byLabel[(string)$row['label']] = [
                'orders' => (int)$row['orders'],
                'revenue' => round((float)$row['revenue'], 2),
            ];
        }

        $cursor = new DateTimeImmutable($start);
        $last = new DateTimeImmutable($end);
        if ($bucket === 'hour') $cursor = $cursor->setTime((int)$cursor->format('H'), 0, 0);
        elseif ($bucket === 'day') $cursor = $cursor->setTime(0, 0, 0);
        else $cursor = $cursor->modify('first day of this month')->setTime(0, 0, 0);

        $series = [];
        $limit = 0;
        while ($cursor <= $last && $limit < 5000) {
            $label = match ($bucket) {
                'hour' => $cursor->format('Y-m-d H:00:00'),
                'month' => $cursor->format('Y-m'),
                default => $cursor->format('Y-m-d'),
            };
            $point = $byLabel[$label] ?? ['orders' => 0, 'revenue' => 0.0];
            $series[] = ['label' => $label, 'orders' => $point['orders'], 'revenue' => $point['revenue']];
            $cursor = match ($bucket) {
                'hour' => $cursor->modify('+1 hour'),
                'month' => $cursor->modify('first day of next month'),
                default => $cursor->modify('+1 day'),
            };
            $limit++;
        }
        return $series;
    }

    /** Revenue is the order total, recognized only for paid completed sales. */
    public static function salesTotals(PDO $pdo, string $start, string $end): array
    {
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) orders,
                    COALESCE(SUM(o.total_amount),0) revenue,
                    COALESCE(SUM(CASE WHEN o.channel='online' THEN o.total_amount ELSE 0 END),0) online,
                    COALESCE(SUM(CASE WHEN o.channel='pos' THEN o.total_amount ELSE 0 END),0) pos
             FROM orders o
             WHERE o.created_at BETWEEN ? AND ?
               AND o.order_status IN ('Delivered','Completed')
               AND EXISTS (SELECT 1 FROM payments pay WHERE pay.order_id=o.id AND pay.payment_status='paid')"
        );
        $stmt->execute([$start, $end]);
        $row = $stmt->fetch();
        return [
            'orders' => (int)$row['orders'],
            'revenue' => round((float)$row['revenue'], 2),
            'online' => round((float)$row['online'], 2),
            'pos' => round((float)$row['pos'], 2),
        ];
    }
}
