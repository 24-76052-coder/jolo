<?php
declare(strict_types=1);

/**
 * Audit-log endpoints for the admin Activity Logs page.
 */

final class AuditController
{
    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_user(['admin']);
                $filters=['search'=>(string)($_GET['search'] ?? ''),'action'=>(string)($_GET['action'] ?? ''),'userId'=>(string)($_GET['userId'] ?? ''),'from'=>(string)($_GET['from'] ?? ''),'to'=>(string)($_GET['to'] ?? ''),'limit'=>(int)($_GET['limit'] ?? 200),'offset'=>(int)($_GET['offset'] ?? 0)];
                respond(['logs'=>AuditModel::rows($pdo,$filters),'actions'=>$pdo->query('SELECT DISTINCT action FROM audit_logs ORDER BY action')->fetchAll(PDO::FETCH_COLUMN)]);
    }
}
