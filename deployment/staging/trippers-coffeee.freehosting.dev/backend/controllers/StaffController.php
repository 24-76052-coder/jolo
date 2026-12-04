<?php
declare(strict_types=1);

/**
 * Staff record management for administrators.
 *
 * Staff sign-in is retired. These rows are retained so attendance, sales, and
 * historical transactions keep their staff attribution, but they are never
 * issued login credentials.
 */

final class StaffController
{
    private const SELECT_FIELDS = 'id,full_name,username,email,phone,avatar,role,account_status,must_change_password,created_at,last_login_at';

    public static function list(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_user(['admin']);
        $rows = $pdo->query("SELECT " . self::SELECT_FIELDS . " FROM users WHERE role IN ('admin','cashier') ORDER BY id")->fetchAll();
        respond(['users' => array_map(static fn($u) => array_merge(public_user($u), ['status' => ucfirst($u['account_status'])]), $rows)]);
    }

    public static function create(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        if (($input['role'] ?? 'cashier') !== 'cashier') fail(403, 'Administrators can only add staff records here.');

        $name = trim((string)($input['name'] ?? ''));
        $email = strtolower(trim((string)($input['email'] ?? '')));
        $username = strtolower(trim((string)($input['username'] ?? '')));
        $avatar = mb_substr(trim((string)($input['avatar'] ?? '')), 0, 40);
        if ($avatar === '') $avatar = initials($name);
        if (mb_strlen($name) < 2 || !valid_email($email) || !preg_match('/^[a-z0-9_.-]{3,40}$/', $username)) {
            fail(422, 'Enter a valid name, username, and email address.');
        }

        try {
            // Unusable random hash: the record can never authenticate.
            $pdo->prepare("INSERT INTO users(full_name,username,email,password_hash,role,avatar,must_change_password) VALUES(?,?,?,?,'cashier',?,0)")
                ->execute([$name, $username, $email, password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT), $avatar]);
        } catch (PDOException $error) {
            if ((string)$error->getCode() === '23000') fail(409, 'That username or email is already in use.');
            throw $error;
        }

        $staffId = (int)$pdo->lastInsertId();
        audit($user, 'users.create', $email, 'Added staff record (sign-in retired)');
        $created = $pdo->prepare('SELECT ' . self::SELECT_FIELDS . ' FROM users WHERE id=?');
        $created->execute([$staffId]);
        respond(['user' => public_user($created->fetch() ?: null)], 201);
    }

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $id = (int)$match[1];
        $target = $pdo->prepare("SELECT id FROM users WHERE id=? AND role='cashier'");
        $target->execute([$id]);
        if (!$target->fetch()) fail(404, 'Staff record not found.');

        $allowed = ['full_name', 'username', 'email', 'phone', 'avatar', 'account_status'];
        $sets = [];
        $params = [];
        foreach ($allowed as $field) {
            $key = $field === 'full_name' ? 'name' : ($field === 'account_status' ? 'status' : $field);
            if (!array_key_exists($key, $input)) continue;
            $value = trim((string)$input[$key]);
            if ($field === 'full_name' && mb_strlen($value) < 2) fail(422, 'Enter a valid staff name.');
            if ($field === 'username') {
                $value = strtolower($value);
                if (!preg_match('/^[a-z0-9_.-]{3,40}$/', $value)) fail(422, 'Use a username with 3 to 40 letters, numbers, dots, underscores, or hyphens.');
            }
            if ($field === 'email') {
                $value = strtolower($value);
                if (!valid_email($value)) fail(422, 'Enter a valid staff email.');
            }
            if ($field === 'avatar') {
                $value = mb_substr($value, 0, 40);
                if ($value === '') $value = initials((string)($input['name'] ?? $user['full_name']));
            }
            if ($field === 'account_status') $value = strtolower($value) === 'suspended' ? 'suspended' : (strtolower($value) === 'inactive' ? 'inactive' : 'active');
            $sets[] = "$field=?";
            $params[] = $value;
        }
        if ($sets) {
            $params[] = $id;
            try {
                $pdo->prepare('UPDATE users SET ' . implode(',', $sets) . ' WHERE id=?')->execute($params);
            } catch (PDOException $error) {
                if ((string)$error->getCode() === '23000') fail(409, 'That email or username is already in use.');
                throw $error;
            }
        }
        audit($user, 'users.update', (string)$id, 'Updated staff record');
        respond(['ok' => true]);
    }

    public static function deactivate(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $id = (int)$match[1];
        if ($id === (int)$user['id']) fail(409, 'You cannot remove your own account.');
        $stmt = $pdo->prepare("UPDATE users SET account_status='inactive' WHERE id=? AND role='cashier'");
        $stmt->execute([$id]);
        if (!$stmt->rowCount()) fail(404, 'Staff record not found.');
        audit($user, 'users.deactivate', (string)$id, 'Archived staff record');
        respond(['ok' => true]);
    }

    public static function permanentlyDelete(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin']);
        $id = (int)$match[1];
        if ($id === (int)$user['id']) fail(409, 'You cannot permanently delete your own account.');

        $target = $pdo->prepare("SELECT id, username, account_status FROM users WHERE id=? AND role='cashier'");
        $target->execute([$id]);
        $staff = $target->fetch();
        if (!$staff) fail(404, 'Staff record not found.');
        if ($staff['account_status'] !== 'inactive') fail(409, 'Archive this staff record before permanently deleting it.');

        try {
            $pdo->prepare("DELETE FROM users WHERE id=? AND role='cashier' AND account_status='inactive'")->execute([$id]);
        } catch (PDOException $error) {
            if ((string)$error->getCode() === '23000') {
                fail(409, 'This staff record still has attendance or sales history that must be kept. It can stay safely archived.');
            }
            throw $error;
        }
        audit($user, 'users.permanently_delete', (string)$id, 'Permanently deleted archived staff record ' . $staff['username']);
        respond(['ok' => true]);
    }
}
