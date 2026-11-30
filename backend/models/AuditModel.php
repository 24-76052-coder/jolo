<?php
declare(strict_types=1);

/**
 * Audit-log reads and writes.
 */

final class AuditModel
{
    public static function rows(PDO $pdo, array $input, bool $limited = false): array
    {
        $where = []; $params = [];
        if (($input['search'] ?? '') !== '') { $where[] = '(a.action LIKE ? OR a.target LIKE ? OR a.details LIKE ? OR u.full_name LIKE ?)'; $term = '%' . trim((string)$input['search']) . '%'; array_push($params, $term, $term, $term, $term); }
        if (($input['action'] ?? '') !== '') { $where[] = 'a.action = ?'; $params[] = (string)$input['action']; }
        if (($input['userId'] ?? '') !== '') { $where[] = 'a.user_id = ?'; $params[] = (int)$input['userId']; }
        if (($input['from'] ?? '') !== '') { $where[] = 'a.created_at >= ?'; $params[] = (string)$input['from'] . ' 00:00:00'; }
        if (($input['to'] ?? '') !== '') { $where[] = 'a.created_at <= ?'; $params[] = (string)$input['to'] . ' 23:59:59'; }
        $sql = 'SELECT a.id,CAST(a.user_id AS CHAR) userId,a.created_at at,u.full_name actor,u.role,a.action,a.target,a.details detail FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id';
        if ($where) $sql .= ' WHERE ' . implode(' AND ', $where);
        $sql .= ' ORDER BY a.id DESC';
        $limit = $limited ? 8 : min(500, max(1, (int)($input['limit'] ?? 200)));
        $offset = $limited ? 0 : max(0, (int)($input['offset'] ?? 0));
        $sql .= ' LIMIT ' . $limit . ' OFFSET ' . $offset;
        $stmt = $pdo->prepare($sql); $stmt->execute($params);
        return $stmt->fetchAll();
    }
}
