<?php
declare(strict_types=1);

/** Admin-only income and expense reporting and expense management. */
final class FinanceController
{
    public static function summary(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $range = strtolower(trim((string)($_GET['range'] ?? 'month')));
        if (!in_array($range, ['today','week','month','year','custom'], true)) fail(422, 'Choose a valid financial period.');
        [$start,$end] = ReportModel::rangeBounds($range, (string)($_GET['from'] ?? ''), (string)($_GET['to'] ?? ''));
        $periods = [];
        foreach (['daily' => 'today','weekly' => 'week','monthly' => 'month','yearly' => 'year'] as $key => $keyRange) {
            [$periodStart,$periodEnd] = ReportModel::rangeBounds($keyRange);
            $periods[$key] = FinanceModel::totals($pdo, $periodStart, $periodEnd);
        }
        respond([
            'period' => ['range'=>$range,'from'=>substr($start,0,10),'to'=>substr($end,0,10)],
            'totals' => FinanceModel::totals($pdo,$start,$end),
            'periodSummaries' => $periods,
            'paymentBreakdown' => FinanceModel::paymentTotals($pdo,$start,$end),
            'expenseCategories' => FinanceModel::categoryTotals($pdo,$start,$end),
            'monthlySeries' => FinanceModel::monthlySeries($pdo),
        ]);
    }

    public static function expenses(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $from = trim((string)($_GET['from'] ?? ''));
        $to = trim((string)($_GET['to'] ?? ''));
        if ($from === '' && $to === '') {
            [$start,$end] = ReportModel::rangeBounds('month');
        } else {
            [$start,$end] = ReportModel::rangeBounds('custom',$from,$to);
        }
        $category = trim((string)($_GET['category'] ?? ''));
        if ($category !== '' && !isset(FinanceModel::CATEGORIES[$category])) fail(422,'Choose a valid expense category.');
        $rows = FinanceModel::expenseRows($pdo,$start,$end,$category);
        $periodTotals = FinanceModel::totals($pdo,$start,$end);
        $monthBounds = ReportModel::rangeBounds('month');
        $yearBounds = ReportModel::rangeBounds('year');
        $monthly = FinanceModel::totals($pdo,$monthBounds[0],$monthBounds[1]);
        $yearly = FinanceModel::totals($pdo,$yearBounds[0],$yearBounds[1]);
        respond([
            'expenses' => array_map(static fn(array $row): array => [
                'id'=>(string)$row['id'],'category'=>(string)$row['category'],
                'categoryLabel'=>FinanceModel::CATEGORIES[(string)$row['category']] ?? 'Other Expenses',
                'amount'=>round((float)$row['amount'],2),'description'=>(string)$row['description'],
                'date'=>(string)$row['expenseDate'],'createdAt'=>(string)$row['createdAt'],
                'createdBy'=>(string)($row['createdBy'] ?? 'Former user'),
            ],$rows),
            'totalExpenses'=>$periodTotals['expenses'],
            'monthlyExpenses'=>$monthly['expenses'],
            'yearlyExpenses'=>$yearly['expenses'],
            'from'=>substr($start,0,10),'to'=>substr($end,0,10),
        ]);
    }

    public static function createExpense(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $data = self::validatedExpense($input);
        $stmt = $pdo->prepare('INSERT INTO expenses(category,amount,description,expense_date,created_by) VALUES(?,?,?,?,?)');
        $stmt->execute([$data['category'],$data['amount'],$data['description'],$data['date'],(int)$user['id']]);
        $id = (int)$pdo->lastInsertId();
        audit($user,'expense.create',(string)$id,$data['category'].' expense added: '.$data['description'],'expense',$id,null,(string)$data['amount']);
        bump_version();
        respond(['ok'=>true,'id'=>(string)$id],201);
    }

    public static function updateExpense(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $id = (int)($match[1] ?? 0);
        $stmt = $pdo->prepare('SELECT id,amount FROM expenses WHERE id=?');
        $stmt->execute([$id]);
        $old = $stmt->fetch();
        if (!$old) fail(404,'Expense record not found.');
        $data = self::validatedExpense($input);
        $pdo->prepare('UPDATE expenses SET category=?,amount=?,description=?,expense_date=? WHERE id=?')
            ->execute([$data['category'],$data['amount'],$data['description'],$data['date'],$id]);
        audit($user,'expense.update',(string)$id,$data['category'].' expense updated: '.$data['description'],'expense',$id,(string)$old['amount'],(string)$data['amount']);
        bump_version();
        respond(['ok'=>true]);
    }

    public static function deleteExpense(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $id = (int)($match[1] ?? 0);
        $stmt = $pdo->prepare('SELECT category,amount,description FROM expenses WHERE id=?');
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) fail(404,'Expense record not found.');
        $pdo->prepare('DELETE FROM expenses WHERE id=?')->execute([$id]);
        audit($user,'expense.delete',(string)$id,$row['category'].' expense deleted: '.$row['description'],'expense',$id,(string)$row['amount'],null);
        bump_version();
        respond(['ok'=>true]);
    }

    private static function validatedExpense(array $input): array
    {
        $category = trim((string)($input['category'] ?? ''));
        if (!isset(FinanceModel::CATEGORIES[$category])) fail(422,'Choose an expense category.');
        $amountText = trim((string)($input['amount'] ?? ''));
        if ($amountText === '' || !is_numeric($amountText)) fail(422,'Enter a valid expense amount.');
        $amount = round((float)$amountText,2);
        if (!is_finite($amount) || $amount <= 0 || $amount > 9999999999.99) fail(422,'Expense amount must be greater than zero and within the allowed limit.');
        $description = trim((string)($input['description'] ?? ''));
        if ($description === '' || mb_strlen($description) > 500) fail(422,'Enter a description or remarks up to 500 characters.');
        $dateText = trim((string)($input['date'] ?? ''));
        $date = DateTimeImmutable::createFromFormat('!Y-m-d',$dateText);
        $errors = DateTimeImmutable::getLastErrors();
        if (!$date || $date->format('Y-m-d') !== $dateText || ($errors && ($errors['warning_count'] || $errors['error_count']))) fail(422,'Enter a valid expense date.');
        return ['category'=>$category,'amount'=>$amount,'description'=>$description,'date'=>$dateText];
    }
}
