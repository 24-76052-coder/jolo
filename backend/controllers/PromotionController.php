<?php
declare(strict_types=1);

/**
 * Promotion CRUD used by the Promotion API and reports.
 */

final class PromotionController
{
    private static function dateValue(mixed $raw): ?string
    {
        $value = trim((string)$raw);
        if ($value === '') return null;
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) $value .= ' 00:00';
        if (!preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/', $value)) fail(422, 'Enter valid promotion start and end dates.');
        $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $value);
        $errors = DateTimeImmutable::getLastErrors();
        if (!$date || ($errors && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            fail(422, 'Enter valid promotion start and end dates.');
        }
        return $date->format('Y-m-d H:i:s');
    }

    private static function validImage(string $image): bool
    {
        return $image === '' || (strlen($image) <= 1000 && preg_match('#^(?:https://|/(?!/)|uploads/)#i', $image) === 1);
    }

    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        $user = current_user();
        $sql = 'SELECT id,title,description,discount_type type,discount_value value,image_url imageUrl,starts_at startsAt,ends_at endsAt,is_active active FROM promotions';
        if (!$user || $user['role'] !== 'admin') {
            $sql .= ' WHERE is_active=1 AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>=NOW())';
        }
        $sql .= ' ORDER BY id DESC';
        $rows = $pdo->query($sql)->fetchAll();
        foreach ($rows as &$row) {
            $row['id'] = (int)$row['id'];
            $row['value'] = (float)$row['value'];
            $row['active'] = (bool)$row['active'];
        }
        unset($row);
        respond(['promotions' => $rows]);
    }

    public static function create(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $title = trim((string)($input['title'] ?? ''));
        $description = trim((string)($input['description'] ?? ''));
        $type = (string)($input['type'] ?? 'message');
        $value = max(0, (float)($input['value'] ?? 0));
        $image = trim((string)($input['imageUrl'] ?? ''));
        if ($title === '' || mb_strlen($title) > 150 || !in_array($type, ['percent', 'amount', 'bundle', 'message'], true) || ($type === 'percent' && $value > 100)) {
            fail(422, 'Enter a title, valid promotion type, and valid discount.');
        }
        if (!self::validImage($image)) fail(422, 'Use an HTTPS image URL or a project-relative image path.');
        $startsAt = self::dateValue($input['startsAt'] ?? '');
        $endsAt = self::dateValue($input['endsAt'] ?? '');

        $pdo->prepare('INSERT INTO promotions(title,description,discount_type,discount_value,image_url,starts_at,ends_at,is_active,created_by) VALUES(?,?,?,?,?,?,?,?,?)')
            ->execute([$title, $description ?: null, $type, $value, $image ?: null, $startsAt, $endsAt, empty($input['active']) ? 0 : 1, $user['id']]);
        audit($user, 'promotion.create', $title, 'Promotion created');
        respond(['ok' => true, 'id' => (int)$pdo->lastInsertId()], 201);
    }

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $id = (int)$match[1];
        $title = trim((string)($input['title'] ?? ''));
        $type = (string)($input['type'] ?? 'message');
        $value = max(0, (float)($input['value'] ?? 0));
        $image = trim((string)($input['imageUrl'] ?? ''));
        if ($title === '' || !in_array($type, ['percent', 'amount', 'bundle', 'message'], true) || ($type === 'percent' && $value > 100)) {
            fail(422, 'Enter valid promotion details.');
        }
        if (!self::validImage($image)) fail(422, 'Use an HTTPS image URL or a project-relative image path.');
        $startsAt = self::dateValue($input['startsAt'] ?? '');
        $endsAt = self::dateValue($input['endsAt'] ?? '');

        $st = $pdo->prepare('UPDATE promotions SET title=?,description=?,discount_type=?,discount_value=?,image_url=?,starts_at=?,ends_at=?,is_active=? WHERE id=?');
        $st->execute([$title, trim((string)($input['description'] ?? '')) ?: null, $type, $value, $image ?: null, $startsAt, $endsAt, empty($input['active']) ? 0 : 1, $id]);
        if (!$st->rowCount()) {
            $check = $pdo->prepare('SELECT id FROM promotions WHERE id=?');
            $check->execute([$id]);
            if (!$check->fetchColumn()) fail(404, 'Promotion not found.');
        }
        audit($user, 'promotion.update', (string)$id, 'Promotion updated');
        respond(['ok' => true]);
    }

    public static function deactivate(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $st = $pdo->prepare('UPDATE promotions SET is_active=0 WHERE id=?');
        $st->execute([(int)$match[1]]);
        audit($user, 'promotion.deactivate', $match[1], 'Promotion deactivated');
        respond(['ok' => true]);
    }
}
