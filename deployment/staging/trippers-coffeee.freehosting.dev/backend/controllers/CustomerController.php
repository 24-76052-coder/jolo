<?php
declare(strict_types=1);

/**
 * Customer records, account status, and password resets.
 */

final class CustomerController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
         require_user(['admin']); respond(['customers'=>CustomerModel::rows($pdo)]);
    }

    public static function updateStatus(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['admin']); $id=(int)$match[1];
                $status=strtolower((string)($input['status'] ?? ''));
                if (!in_array($status,['active','inactive','suspended'],true)) fail(422,'Choose a valid account status.');
                $stmt=$pdo->prepare("UPDATE users SET account_status=? WHERE id=? AND role='customer'"); $stmt->execute([$status,$id]);
                if (!$stmt->rowCount()) fail(404,'Customer not found.');
                audit($user,'customer.status',(string)$id,'Customer set to '.$status); respond(['ok'=>true]);
    }
}
