<?php
declare(strict_types=1);

/**
 * Attendance endpoints: staff clock in/out and attendance records.
 */

final class AttendanceController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user=require_user(['admin','cashier']);$sql="SELECT CAST(a.id AS CHAR) id,CAST(a.cashier_id AS CHAR) userId,u.full_name userName,u.role,a.shift_date date,a.time_in timeIn,a.time_out timeOut,a.status FROM attendance a JOIN users u ON u.id=a.cashier_id";if($user['role']==='cashier'){$st=$pdo->prepare($sql.' WHERE a.cashier_id=? ORDER BY a.shift_date DESC');$st->execute([$user['id']]);$rows=$st->fetchAll();}else$rows=$pdo->query($sql.' ORDER BY a.shift_date DESC')->fetchAll();respond(['records'=>$rows]);
    }

    public static function clock(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();$user=require_user(['admin','cashier']);$action=(string)($input['action']??'');if(!in_array($action,['in','out'],true))fail(422,'Choose time in or time out.');$pdo->beginTransaction();try{$st=$pdo->prepare('SELECT * FROM attendance WHERE cashier_id=? AND shift_date=CURDATE() FOR UPDATE');$st->execute([$user['id']]);$row=$st->fetch();if($action==='in'){if($row&&$row['time_in'])fail(409,'You are already timed in today.');if($row)$pdo->prepare('UPDATE attendance SET time_in=NOW(),status=IF(HOUR(NOW())>=9,\'Late\',\'On time\') WHERE id=?')->execute([$row['id']]);else$pdo->prepare("INSERT INTO attendance(cashier_id,shift_date,time_in,status) VALUES(?,CURDATE(),NOW(),IF(HOUR(NOW())>=9,'Late','On time'))")->execute([$user['id']]);}else{if(!$row||!$row['time_in'])fail(409,'Time in before you time out.');if($row['time_out'])fail(409,'You are already timed out today.');$pdo->prepare("UPDATE attendance SET time_out=NOW(),status='Complete' WHERE id=?")->execute([$row['id']]);}$pdo->commit();audit($user,'attendance.'.$action,date('Y-m-d'),'Timed '.$action);respond(['ok'=>true]);}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
    }
}
