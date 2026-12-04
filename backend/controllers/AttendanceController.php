<?php
declare(strict_types=1);

/**
 * Attendance endpoints: administrator-managed staff shift records.
 *
 * Staff accounts can no longer sign in, so attendance is recorded and
 * corrected from the admin panel while historical rows are preserved.
 */

final class AttendanceController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $sql = "SELECT CAST(a.id AS CHAR) id,CAST(a.cashier_id AS CHAR) userId,u.full_name userName,u.role,
                       a.shift_date date,a.time_in timeIn,a.time_out timeOut,a.status,a.notes
                FROM attendance a JOIN users u ON u.id=a.cashier_id
                ORDER BY a.shift_date DESC, a.time_in DESC";
        respond(['records' => $pdo->query($sql)->fetchAll()]);
    }

    /** Record or correct a staff shift from the admin attendance page. */
    public static function record(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);

        $staffId = (int)($input['userId'] ?? 0);
        $date = trim((string)($input['date'] ?? ''));
        $timeIn = trim((string)($input['timeIn'] ?? ''));
        $timeOut = trim((string)($input['timeOut'] ?? ''));
        $status = trim((string)($input['status'] ?? ''));
        $notes = mb_substr(trim((string)($input['notes'] ?? '')), 0, 500);

        $staff = $pdo->prepare("SELECT id, full_name FROM users WHERE id=? AND role='cashier' LIMIT 1");
        $staff->execute([$staffId]);
        $staffRow = $staff->fetch();
        if (!$staffRow) fail(404, 'Choose a valid staff record.');

        $dateValue = DateTime::createFromFormat('Y-m-d', $date);
        if (!$dateValue || $dateValue->format('Y-m-d') !== $date) fail(422, 'Choose a valid shift date.');

        $normalizeTime = static function (string $value) use ($date): ?string {
            if ($value === '') return null;
            foreach (['H:i', 'H:i:s'] as $format) {
                $time = DateTime::createFromFormat($format, $value);
                if ($time && $time->format($format) === $value) {
                    return $date . ' ' . $time->format('H:i:s');
                }
            }
            return null;
        };
        $timeInSql = $normalizeTime($timeIn);
        $timeOutSql = $normalizeTime($timeOut);
        if ($timeIn !== '' && $timeInSql === null) fail(422, 'Enter a valid time in.');
        if ($timeOut !== '' && $timeOutSql === null) fail(422, 'Enter a valid time out.');
        if ($timeInSql === null && $timeOutSql !== null) fail(422, 'Record a time in before the time out.');
        if ($timeInSql !== null && $timeOutSql !== null && strtotime($timeOutSql) < strtotime($timeInSql)) {
            fail(422, 'Time out cannot be earlier than time in.');
        }
        if ($status === '') $status = $timeInSql !== null && (int)date('G', strtotime($timeInSql)) >= 9 ? 'Late' : 'On time';
        $status = mb_substr($status, 0, 30);

        $pdo->prepare(
            'INSERT INTO attendance(cashier_id, shift_date, time_in, time_out, status, notes)
             VALUES(?,?,?,?,?,?)
             ON DUPLICATE KEY UPDATE time_in=VALUES(time_in), time_out=VALUES(time_out), status=VALUES(status), notes=VALUES(notes)'
        )->execute([$staffId, $date, $timeInSql, $timeOutSql, $status, $notes !== '' ? $notes : null]);

        audit($user, 'attendance.record', $date, 'Recorded shift for ' . (string)$staffRow['full_name']);
        respond(['ok' => true]);
    }

    public static function clock(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $action = (string)($input['action'] ?? '');
        if (!in_array($action, ['in', 'out'], true)) fail(422, 'Choose time in or time out.');
        $pdo->beginTransaction();
        try {
            $st = $pdo->prepare('SELECT * FROM attendance WHERE cashier_id=? AND shift_date=CURDATE() FOR UPDATE');
            $st->execute([$user['id']]);
            $row = $st->fetch();
            if ($action === 'in') {
                if ($row && $row['time_in']) fail(409, 'You are already timed in today.');
                if ($row) $pdo->prepare("UPDATE attendance SET time_in=NOW(),status=IF(HOUR(NOW())>=9,'Late','On time') WHERE id=?")->execute([$row['id']]);
                else $pdo->prepare("INSERT INTO attendance(cashier_id,shift_date,time_in,status) VALUES(?,CURDATE(),NOW(),IF(HOUR(NOW())>=9,'Late','On time'))")->execute([$user['id']]);
            } else {
                if (!$row || !$row['time_in']) fail(409, 'Time in before you time out.');
                if ($row['time_out']) fail(409, 'You are already timed out today.');
                $pdo->prepare('UPDATE attendance SET time_out=NOW() WHERE id=?')->execute([$row['id']]);
            }
            $pdo->commit();
            audit($user, 'attendance.' . $action, date('Y-m-d'), 'Timed ' . $action);
            respond(['ok' => true]);
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }
}
