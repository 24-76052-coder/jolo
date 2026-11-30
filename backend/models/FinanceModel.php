<?php
declare(strict_types=1);

/** Read-only financial aggregates and prepared expense queries. */
final class FinanceModel
{
    public const CATEGORIES = [
        'electricity' => 'Kuryente (Electricity)',
        'rent' => 'Rent (Upa)',
        'water' => 'Tubig (Water)',
        'internet' => 'Internet',
        'supplies' => 'Supplies',
        'maintenance' => 'Maintenance',
        'other' => 'Other Expenses',
    ];

    public static function totals(PDO $pdo, string $start, string $end): array
    {
        $sales = $pdo->prepare(
            "SELECT COUNT(*) sales, COALESCE(SUM(o.total_amount),0) income
             FROM orders o
             WHERE o.created_at BETWEEN ? AND ?
               AND o.order_status IN ('Delivered','Completed')
               AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.payment_status='paid')"
        );
        $sales->execute([$start, $end]);
        $salesRow = $sales->fetch() ?: ['sales' => 0, 'income' => 0];

        $expenses = $pdo->prepare('SELECT COALESCE(SUM(amount),0) FROM expenses WHERE expense_date BETWEEN DATE(?) AND DATE(?)');
        $expenses->execute([$start, $end]);
        $income = round((float)$salesRow['income'], 2);
        $expenseTotal = round((float)$expenses->fetchColumn(), 2);
        return [
            'sales' => (int)$salesRow['sales'],
            'income' => $income,
            'expenses' => $expenseTotal,
            'netProfit' => round($income - $expenseTotal, 2),
        ];
    }

    public static function expenseRows(PDO $pdo, string $start, string $end, string $category = ''): array
    {
        $sql = 'SELECT e.id,e.category,e.amount,e.description,e.expense_date expenseDate,e.created_at createdAt,u.full_name createdBy FROM expenses e LEFT JOIN users u ON u.id=e.created_by WHERE e.expense_date BETWEEN DATE(?) AND DATE(?)';
        $params = [$start, $end];
        if ($category !== '') { $sql .= ' AND e.category=?'; $params[] = $category; }
        $sql .= ' ORDER BY e.expense_date DESC,e.id DESC LIMIT 500';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    }

    public static function categoryTotals(PDO $pdo, string $start, string $end): array
    {
        $stmt = $pdo->prepare('SELECT category,COUNT(*) entries,COALESCE(SUM(amount),0) amount FROM expenses WHERE expense_date BETWEEN DATE(?) AND DATE(?) GROUP BY category ORDER BY amount DESC');
        $stmt->execute([$start, $end]);
        return array_map(static fn(array $row): array => [
            'category' => (string)$row['category'],
            'label' => self::CATEGORIES[(string)$row['category']] ?? 'Other Expenses',
            'entries' => (int)$row['entries'],
            'amount' => round((float)$row['amount'], 2),
        ], $stmt->fetchAll());
    }

    public static function paymentTotals(PDO $pdo, string $start, string $end): array
    {
        $stmt = $pdo->prepare(
            "SELECT CASE LOWER(TRIM(p.payment_method))
                      WHEN 'cash' THEN 'Cash' WHEN 'gcash' THEN 'GCash'
                      WHEN 'maya' THEN 'Maya' WHEN 'card' THEN 'Card' ELSE 'Other'
                    END method,
                    COUNT(*) sales,COALESCE(SUM(o.total_amount),0) amount
             FROM orders o JOIN payments p ON p.order_id=o.id AND p.payment_status='paid'
             WHERE o.created_at BETWEEN ? AND ? AND o.order_status IN ('Delivered','Completed')
             GROUP BY method ORDER BY amount DESC"
        );
        $stmt->execute([$start, $end]);
        return array_map(static fn(array $row): array => [
            'method' => (string)$row['method'], 'sales' => (int)$row['sales'], 'amount' => round((float)$row['amount'], 2),
        ], $stmt->fetchAll());
    }

    public static function monthlySeries(PDO $pdo): array
    {
        $from = (new DateTimeImmutable('first day of this month'))->modify('-11 months')->setTime(0, 0, 0);
        $to = (new DateTimeImmutable('last day of this month'))->setTime(23, 59, 59);
        $start = $from->format('Y-m-d H:i:s');
        $end = $to->format('Y-m-d H:i:s');
        $incomeStmt = $pdo->prepare(
            "SELECT DATE_FORMAT(o.created_at,'%Y-%m') month,COALESCE(SUM(o.total_amount),0) amount
             FROM orders o WHERE o.created_at BETWEEN ? AND ? AND o.order_status IN ('Delivered','Completed')
               AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.payment_status='paid')
             GROUP BY month"
        );
        $incomeStmt->execute([$start, $end]);
        $income = [];
        foreach ($incomeStmt->fetchAll() as $row) $income[(string)$row['month']] = round((float)$row['amount'], 2);
        $expenseStmt = $pdo->prepare("SELECT DATE_FORMAT(expense_date,'%Y-%m') month,COALESCE(SUM(amount),0) amount FROM expenses WHERE expense_date BETWEEN DATE(?) AND DATE(?) GROUP BY month");
        $expenseStmt->execute([$start, $end]);
        $expenses = [];
        foreach ($expenseStmt->fetchAll() as $row) $expenses[(string)$row['month']] = round((float)$row['amount'], 2);

        $series = [];
        $cursor = $from;
        while ($cursor <= $to) {
            $month = $cursor->format('Y-m');
            $in = $income[$month] ?? 0.0;
            $out = $expenses[$month] ?? 0.0;
            $series[] = ['month' => $month, 'label' => $cursor->format('M Y'), 'income' => $in, 'expenses' => $out, 'netProfit' => round($in - $out, 2)];
            $cursor = $cursor->modify('first day of next month');
        }
        return $series;
    }
}
