<?php
declare(strict_types=1);

/**
 * Signed-in user profile updates and profile-photo uploads.
 *
 * Profile photos are validated image data, written to uploads/profiles, and
 * stored on the user row as a project-relative path. The initials fallback is
 * kept for accounts without a photo.
 */
final class ProfileController
{
    private const MAX_AVATAR_BYTES = 1048576;

    public static function update(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin', 'cashier']);

        $name = trim((string)($input['name'] ?? $user['full_name']));
        $email = strtolower(trim((string)($input['email'] ?? $user['email'])));
        $phone = trim((string)($input['phone'] ?? $user['phone'] ?? ''));

        // The photo has its own endpoint. Keep an existing uploaded path unless
        // the client sends a short initials value, which is still supported for
        // accounts that prefer the text avatar.
        $avatar = (string)($user['avatar'] ?? '');
        $avatarInput = trim((string)($input['avatar'] ?? ''));
        if ($avatarInput !== '' && mb_strlen($avatarInput) <= 40
            && !preg_match('#^(?:uploads/|https?://|data:)#i', $avatarInput)) {
            $avatar = $avatarInput;
        }
        if ($avatar === '') {
            $avatar = initials($name);
        }

        if (mb_strlen($name) < 2 || !valid_email($email)) {
            fail(422, 'Enter a valid name and email.');
        }

        $password = (string)($input['password'] ?? '');
        $hash = null;
        if ($password !== '') {
            if (mb_strlen($password) < 8) {
                fail(422, 'Choose a password with at least 8 characters.');
            }
            $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id=?');
            $stmt->execute([$user['id']]);
            if (!password_verify((string)($input['currentPassword'] ?? ''), (string)$stmt->fetchColumn())) {
                fail(403, 'Your current password is incorrect.');
            }
            $hash = password_hash($password, PASSWORD_DEFAULT);
        }

        try {
            if ($hash !== null) {
                $pdo->prepare('UPDATE users SET full_name=?,email=?,phone=?,avatar=?,password_hash=? WHERE id=?')
                    ->execute([$name, $email, $phone, $avatar, $hash, $user['id']]);
            } else {
                $pdo->prepare('UPDATE users SET full_name=?,email=?,phone=?,avatar=? WHERE id=?')
                    ->execute([$name, $email, $phone, $avatar, $user['id']]);
            }
        } catch (PDOException $error) {
            if ($error->getCode() === '23000') {
                fail(409, 'That email is already in use.');
            }
            throw $error;
        }

        audit($user, 'profile.update', (string)$user['id'], $hash !== null ? 'Profile and password updated' : 'Profile updated');
        respond(['user' => public_user(current_user())]);
    }

    /**
     * POST /api/profile/avatar accepts a data-URL image and stores it.
     * DELETE /api/profile/avatar removes the photo and restores initials.
     */
    public static function avatar(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $user = require_user(['admin', 'cashier']);
        $current = (string)($user['avatar'] ?? '');

        if (($method ?? 'POST') === 'DELETE') {
            self::removeAvatarFile($current);
            $pdo->prepare('UPDATE users SET avatar=? WHERE id=?')
                ->execute([initials((string)$user['full_name']), $user['id']]);
            audit($user, 'profile.avatar', (string)$user['id'], 'Profile photo removed');
            respond(['user' => public_user(current_user())]);
        }

        $image = (string)($input['image'] ?? '');
        if ($image === '') {
            fail(422, 'Choose an image to upload.');
        }
        if (strlen($image) > 1500000) {
            fail(422, 'Profile pictures must be smaller than 1 MB.');
        }
        if (!preg_match('#^data:image/(?:png|jpe?g|webp|gif);base64,#i', $image, $match)) {
            fail(422, 'Use a PNG, JPG, WEBP, or GIF image.');
        }

        $binary = base64_decode(substr($image, strlen($match[0])), true);
        if ($binary === false || $binary === '') {
            fail(422, 'The image could not be read.');
        }
        if (strlen($binary) > self::MAX_AVATAR_BYTES) {
            fail(422, 'Profile pictures must be smaller than 1 MB.');
        }

        $details = @getimagesizefromstring($binary);
        $extensions = [
            'image/png' => 'png',
            'image/jpeg' => 'jpg',
            'image/webp' => 'webp',
            'image/gif' => 'gif',
        ];
        $mime = is_array($details) ? (string)($details['mime'] ?? '') : '';
        if (!isset($extensions[$mime])) {
            fail(422, 'Use a PNG, JPG, WEBP, or GIF image.');
        }

        $filename = 'user-' . (int)$user['id'] . '-' . bin2hex(random_bytes(6)) . '.' . $extensions[$mime];
        $path = upload_dir('profiles') . DIRECTORY_SEPARATOR . $filename;
        if (file_put_contents($path, $binary) === false) {
            fail(500, 'The profile picture could not be saved.');
        }

        self::removeAvatarFile($current);
        $avatar = public_upload_path('profiles', $filename);
        $pdo->prepare('UPDATE users SET avatar=? WHERE id=?')->execute([$avatar, $user['id']]);
        audit($user, 'profile.avatar', (string)$user['id'], 'Profile photo updated');
        respond(['user' => public_user(current_user())]);
    }

    /** Delete only files this application created inside uploads/profiles. */
    private static function removeAvatarFile(string $avatar): void
    {
        if (!preg_match('#^uploads/profiles/([A-Za-z0-9._-]+)$#', $avatar, $match)) {
            return;
        }
        $path = upload_dir('profiles') . DIRECTORY_SEPARATOR . $match[1];
        if (is_file($path)) {
            @unlink($path);
        }
    }
}
