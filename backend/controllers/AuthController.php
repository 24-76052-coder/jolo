<?php
declare(strict_types=1);

/**
 * Administrator and customer authentication: sessions, login, registration, and passwords.
 */

final class AuthController
{
    public static function me(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                $user=current_user(); respond(['user'=>public_user($user),'maintenanceMode'=>(bool)(SettingsModel::store($pdo)['maintenanceMode'] ?? false)]);
    }

    public static function login(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write();
                $identifier=strtolower(trim((string)($input['identifier'] ?? $input['email'] ?? $input['username'] ?? ''))); $password=(string)($input['password'] ?? '');
                if ($identifier==='') fail(422,'Enter your email address or username.');
                if ($password==='') fail(422,'Enter your password.');
                $stmt=$pdo->prepare('SELECT * FROM users WHERE email=? OR username=? LIMIT 1'); $stmt->execute([$identifier,$identifier]); $user=$stmt->fetch();
                if (!$user) fail(401,'No account was found with that email or username.');
                if (!password_verify($password,(string)$user['password_hash'])) fail(401,'Incorrect password.');
                if ($user['account_status']!=='active') fail(403,'This account is deactivated. Ask an administrator for help.');
                $role=(string)$user['role'];
                if ($role==='cashier') fail(403,'Staff sign-in has been retired. Ask an administrator for help.');
                $portal=strtolower(trim((string)($input['portal'] ?? '')));
                if ($portal==='shared') {
                    if (!in_array($role,['admin','customer'],true)) fail(403,'This account cannot sign in here.');
                } else {
                    if ($portal!=='' && $portal!=='admin') fail(403,'Use the administrator sign-in page.');
                    if ($role==='customer') fail(403,'This account belongs to the customer storefront. Use the customer sign-in page.');
                    if ($role!=='admin') fail(403,'This account does not have an administrator workspace.');
                }
                $guestSessionId = $role==='customer' && $portal==='shared' ? session_id() : '';
                $visitorId = $role==='customer' && $portal==='shared' ? (string)($_SESSION['analytics_visitor_id'] ?? '') : '';
                set_authenticated_session($user);
                remember_session(!empty($input['remember']));
                if ($role==='customer' && $portal==='shared') {
                    WebsiteAnalyticsService::associateGuestSession($pdo,(int)$user['id'],$visitorId,$guestSessionId);
                    WebsiteAnalyticsService::recordLogin($pdo,(int)$user['id'],$visitorId);
                } else {
                    audit($user,'auth.login',$identifier,ucfirst($role).' login');
                }
                $pdo->prepare('UPDATE users SET last_login_at=NOW() WHERE id=?')->execute([$user['id']]);
                $user=current_user(); respond(['user'=>public_user($user),'role'=>$role]);
    }

    public static function changePassword(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write();
                $user = current_user();
                if (!$user || $user['role'] !== 'admin') fail(401, 'Sign in to continue.');
                $mustChangePassword = !empty($user['must_change_password']);
                $currentPassword = (string)($input['currentPassword'] ?? '');
                $password = (string)($input['password'] ?? '');
                if ($password === '') fail(422, 'Enter a new password.');
                if (mb_strlen($password) < 8 || !preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9]/', $password)) {
                    fail(422, 'Choose a password with at least 8 characters, including a letter and a number.');
                }
                if ($currentPassword === '') fail(422, 'Enter your temporary or current password.');
                $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id=?');
                $stmt->execute([$user['id']]);
                if (!password_verify($currentPassword, (string)$stmt->fetchColumn())) fail(403, 'Your temporary or current password is incorrect.');
                $pdo->prepare('UPDATE users SET password_hash=?,must_change_password=0 WHERE id=?')->execute([password_hash($password, PASSWORD_DEFAULT), $user['id']]);
                session_regenerate_id(true);
                $_SESSION['user_id'] = (int)$user['id'];
                $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
                audit($user, 'auth.password', (string)$user['id'], $mustChangePassword ? 'Completed first administrator password setup' : 'Administrator password changed');
                respond(['ok' => true, 'user' => public_user(current_user())]);
    }

    public static function logout(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
         require_write(); $actor=current_user(); if($actor) audit($actor,'auth.logout',(string)$actor['id'],'Signed out'); end_session(); respond(['ok'=>true]);
    }

    public static function forgot(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $email = strtolower(trim((string)($input['email'] ?? '')));
        if (!valid_email($email)) fail(422, 'Enter a valid email address.');

        $mailFrom = trim((string)(trippers_env('TRIPPERS_MAIL_FROM') ?? ''));
        $smtpHost = trim((string)(trippers_env('TRIPPERS_SMTP_HOST') ?? ''));
        $smtpUser = trim((string)(trippers_env('TRIPPERS_SMTP_USER') ?? ''));
        $smtpPassword = (string)(trippers_env('TRIPPERS_SMTP_PASSWORD') ?? '');
        if (!valid_email($mailFrom) || $smtpHost === '' || $smtpUser === '' || $smtpPassword === '') {
            respond(['ok' => true, 'message' => 'Password reset email is not configured on this server yet. Please contact the store administrator.']);
        }

        $pdo->exec("CREATE TABLE IF NOT EXISTS password_reset_tokens (
            token_hash CHAR(64) NOT NULL PRIMARY KEY,
            user_id BIGINT UNSIGNED NOT NULL,
            expires_at DATETIME NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            KEY idx_password_reset_user_created (user_id, created_at),
            CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

        $stmt = $pdo->prepare("SELECT id, full_name FROM users WHERE email=? AND account_status='active' AND role IN ('admin','customer') LIMIT 1");
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        $message = 'If an active account uses that email, a reset link will arrive shortly. Check your spam folder, or contact the store administrator.';
        if (!$user) respond(['ok' => true, 'message' => $message]);

        $recent = $pdo->prepare('SELECT 1 FROM password_reset_tokens WHERE user_id=? AND created_at > DATE_SUB(NOW(), INTERVAL 60 SECOND) LIMIT 1');
        $recent->execute([$user['id']]);
        if ($recent->fetchColumn()) respond(['ok' => true, 'message' => $message]);

        $token = bin2hex(random_bytes(32));
        $pdo->prepare('DELETE FROM password_reset_tokens WHERE user_id=?')->execute([$user['id']]);
        $pdo->prepare('INSERT INTO password_reset_tokens (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(NOW(), INTERVAL 1 HOUR))')
            ->execute([hash('sha256', $token), $user['id']]);

        $resetUrl = absolute_app_url('auth/forgot-password.html', ['token' => $token]);
        $subject = 'Reset your Trippers Coffee password';
        $body = "Hello {$user['full_name']},\n\nUse this link within one hour to reset your password:\n{$resetUrl}\n\nIf you did not request this, you can ignore this email.\n";
        try {
            SmtpMailer::send($mailFrom, $email, $subject, $body);
        } catch (Throwable $error) {
            $pdo->prepare('DELETE FROM password_reset_tokens WHERE token_hash=?')->execute([hash('sha256', $token)]);
            error_log('Trippers password reset email could not be sent: ' . $error->getMessage());
        }
        respond(['ok' => true, 'message' => $message]);
    }

    public static function resetPassword(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();
        $token = strtolower(trim((string)($input['token'] ?? '')));
        $password = (string)($input['password'] ?? '');
        if (!preg_match('/^[a-f0-9]{64}$/', $token)) fail(422, 'This reset link is invalid or has expired. Request a new one.');
        if (mb_strlen($password) < 8 || !preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9]/', $password)) {
            fail(422, 'Choose a password with at least 8 characters, including a letter and a number.');
        }

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND expires_at>NOW() LIMIT 1 FOR UPDATE');
            $stmt->execute([hash('sha256', $token)]);
            $userId = $stmt->fetchColumn();
            if (!$userId) {
                $pdo->rollBack();
                fail(422, 'This reset link is invalid or has expired. Request a new one.');
            }
            $pdo->prepare('UPDATE users SET password_hash=?,must_change_password=0 WHERE id=?')
                ->execute([password_hash($password, PASSWORD_DEFAULT), $userId]);
            $pdo->prepare('DELETE FROM password_reset_tokens WHERE user_id=?')->execute([$userId]);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $error;
        }
        end_session();
        respond(['ok' => true, 'message' => 'Your password was reset. Sign in with your new password.']);
    }

    public static function customerLogin(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write();
                $email=strtolower(trim((string)($input['email'] ?? ''))); $password=(string)($input['password'] ?? '');
                if ($email==='') fail(422,'Enter your email address.');
                if ($password==='') fail(422,'Enter your password.');
                $stmt=$pdo->prepare('SELECT * FROM users WHERE email=? LIMIT 1'); $stmt->execute([$email]); $user=$stmt->fetch();
                if (!$user) fail(401,'No customer account was found with that email.');
                if ($user['role']==='cashier') fail(403,'Staff sign-in is no longer available. Contact an administrator for help.');
                if ($user['role']!=='customer') fail(403,'That email belongs to an administrator account. Use the admin sign-in page.');
                if (!password_verify($password,(string)$user['password_hash'])) fail(401,'Incorrect password.');
                if ($user['account_status']!=='active') fail(403,'This account is deactivated. Contact the store.');
                $guestSessionId=session_id(); $visitorId=(string)($_SESSION['analytics_visitor_id'] ?? '');
                set_authenticated_session($user);
                WebsiteAnalyticsService::associateGuestSession($pdo,(int)$user['id'],$visitorId,$guestSessionId);
                WebsiteAnalyticsService::recordLogin($pdo,(int)$user['id'],$visitorId);
                remember_session(!empty($input['remember']));
                $pdo->prepare('UPDATE users SET last_login_at=NOW() WHERE id=?')->execute([$user['id']]); respond(['user'=>public_user(current_user())]);
    }

    public static function googleStart(array $ctx): void
    {
        if (!GoogleAuthService::isConfigured()) {
            self::googleRedirect(['google' => 'unconfigured']);
        }
        $state = bin2hex(random_bytes(24));
        $mode = (string)($_GET['mode'] ?? 'login');
        $_SESSION['google_oauth_mode'] = in_array($mode, ['login', 'signup'], true) ? $mode : 'login';
        $_SESSION['google_oauth_state'] = $state;
        $_SESSION['google_oauth_next'] = self::safeGoogleNext((string)($_GET['next'] ?? ''));
        $url = GoogleAuthService::authorizationUrl(self::googleRedirectUri(), $state);
        header('Location: ' . $url, true, 302);
        exit;
    }

    public static function googleCallback(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        try {
            if (!GoogleAuthService::isConfigured()) {
                self::googleRedirect(['google' => 'unconfigured']);
            }
            if (!empty($_GET['error'])) {
                self::googleRedirect(['google' => 'denied']);
            }
            $state = (string)($_GET['state'] ?? '');
            $expected = (string)($_SESSION['google_oauth_state'] ?? '');
            $next = (string)($_SESSION['google_oauth_next'] ?? '');
            $mode = (string)($_SESSION['google_oauth_mode'] ?? 'login');
            unset($_SESSION['google_oauth_state'], $_SESSION['google_oauth_next'], $_SESSION['google_oauth_mode']);
            $mode = in_array($mode, ['login', 'signup'], true) ? $mode : 'login';
            if ($expected === '' || !hash_equals($expected, $state)) {
                self::googleRedirect(['google' => 'invalid']);
            }
            $code = (string)($_GET['code'] ?? '');
            if ($code === '') {
                self::googleRedirect(['google' => 'invalid']);
            }

            try {
                // Verifies the signed ID token (RS256/JWK or x5c) and returns
                // only claims that passed signature and audience checks.
                $info = GoogleAuthService::verifyCode($code, self::googleRedirectUri());
            } catch (Throwable $error) {
                // Whitelisted category only: never log a code, token, or secret.
                $category = GoogleAuthService::safeFailureCategory($error->getMessage());
                error_log('Trippers Google verification failed: ' . $category);
                self::googleRedirect(['google' => $category]);
            }
            $email = strtolower(trim((string)($info['email'] ?? '')));
            $verified = !empty($info['email_verified']) && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
            $domain = GoogleAuthService::config()['domain'];
            if (!$verified || $email === '' || ($domain !== '*' && !str_ends_with($email, '@' . $domain))) {
                self::googleRedirect(['google' => 'domain']);
            }

            $stmt = $pdo->prepare('SELECT * FROM users WHERE email=? LIMIT 1');
            $stmt->execute([$email]);
            $user = $stmt->fetch();
            if ($user && ((string)$user['role'] !== 'customer' || (string)$user['account_status'] !== 'active')) {
                self::googleRedirect(['google' => 'unavailable']);
            }
            if (!$user && $mode !== 'signup') {
                self::googleRedirect(['google' => 'noaccount']);
            }
            if (!$user) {
                $name = trim((string)($info['name'] ?? ''));
                if ($name === '') {
                    $name = trim((string)($info['given_name'] ?? '') . ' ' . (string)($info['family_name'] ?? ''));
                }
                if ($name === '') $name = 'Trippers Customer';
                $name = mb_substr($name, 0, 120);
                try {
                    $insert = $pdo->prepare(
                        "INSERT INTO users (full_name,email,password_hash,email_verified,role,account_status,last_login_at)
                         VALUES (?,?,?,1,'customer','active',NOW())"
                    );
                    // Google accounts never receive a usable password.
                    $insert->execute([$name, $email, password_hash(bin2hex(random_bytes(32)), PASSWORD_DEFAULT)]);
                    $userId = (int)$pdo->lastInsertId();
                    $stmt = $pdo->prepare("SELECT * FROM users WHERE id=? AND role='customer' AND account_status='active' LIMIT 1");
                    $stmt->execute([$userId]);
                    $user = $stmt->fetch();
                    if (!$user) throw new RuntimeException('The new customer account could not be loaded.');
                    audit(null, 'customer.google_signup', $email, 'Customer account created with Google');
                } catch (PDOException $error) {
                    if ((string)$error->getCode() !== '23000') throw $error;
                    $stmt = $pdo->prepare("SELECT * FROM users WHERE email=? AND role='customer' AND account_status='active' LIMIT 1");
                    $stmt->execute([$email]);
                    $user = $stmt->fetch();
                    if (!$user) self::googleRedirect(['google' => 'error']);
                }
            }

            set_authenticated_session($user);
            $pdo->prepare('UPDATE users SET last_login_at=NOW() WHERE id=?')->execute([$user['id']]);
            audit($user, $mode === 'signup' ? 'auth.google_signup' : 'auth.google_login', $email, $mode === 'signup' ? 'Google sign-up' : 'Google sign-in');
            self::googleRedirect([], $next !== '' ? $next : 'website/index.html');
        } catch (PDOException $error) {
            error_log('Trippers Google sign-in database error: ' . $error->getMessage());
            self::googleRedirect(['google' => 'error']);
        } catch (Throwable $error) {
            error_log('Trippers Google sign-in error: ' . $error->getMessage());
            self::googleRedirect(['google' => 'error']);
        }
    }

    private static function googleRedirectUri(): string
    {
        $configured = trim((string)(trippers_env('GOOGLE_REDIRECT_URI') ?: ''));
        if ($configured !== '') return rawurldecode($configured);
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
        $scheme = $https ? 'https' : 'http';
        $host = (string)($_SERVER['HTTP_HOST'] ?? 'localhost');
        // app_url() percent-encodes each segment; http_build_query() in the
        // Google helper will encode it again, so decode once here.
        return rawurldecode($scheme . '://' . $host . app_url('/api/customer/google/callback'));
    }

    private static function safeGoogleNext(string $next): string
    {
        $next = trim($next);
        if ($next === '') return '';
        if (preg_match('#^(?:website/[A-Za-z0-9._/?=&%+-]+\.html|/[A-Za-z0-9._/?=&%+-]+\.html)$#', $next)) {
            return ltrim($next, '/');
        }
        return '';
    }

    private static function googleRedirect(array $params, string $path = 'auth/customer-login.html'): never
    {
        $url = app_url($path);
        if ($params !== []) {
            $url .= '?' . http_build_query($params, '', '&', PHP_QUERY_RFC3986);
        }
        header('Location: ' . $url, true, 302);
        exit;
    }

    public static function customerRegister(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
        require_write();

        $name = trim((string)($input['name'] ?? $input['fullName'] ?? $input['full_name'] ?? ''));
        $email = strtolower(trim((string)($input['email'] ?? '')));
        $password = (string)($input['password'] ?? '');

        if (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
            fail(422, 'Enter your full name (2 to 120 characters).');
        }
        if (!valid_email($email)) fail(422, 'Enter a valid email address.');
        if (mb_strlen($password) < 8 || !preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9]/', $password)) {
            fail(422, 'Choose a password with at least 8 characters, including a letter and a number.');
        }

        $stmt = $pdo->prepare('SELECT id FROM users WHERE email=? LIMIT 1');
        $stmt->execute([$email]);
        if ($stmt->fetchColumn() !== false) {
            fail(409, 'An account with this email already exists. Sign in instead.');
        }

        try {
            $insert = $pdo->prepare(
                "INSERT INTO users (full_name,email,password_hash,role,account_status,last_login_at)
                 VALUES (?,?,?,'customer','active',NOW())"
            );
            $insert->execute([$name, $email, password_hash($password, PASSWORD_DEFAULT)]);
            $userId = (int)$pdo->lastInsertId();

            $stmt = $pdo->prepare("SELECT * FROM users WHERE id=? AND role='customer' AND account_status='active' LIMIT 1");
            $stmt->execute([$userId]);
            $user = $stmt->fetch();
            if (!$user) throw new RuntimeException('The new customer account could not be loaded.');
        } catch (PDOException $error) {
            if ((string)$error->getCode() === '23000') {
                fail(409, 'An account with this email already exists. Sign in instead.');
            }
            throw $error;
        }

        $guestSessionId = session_id();
        $visitorId = (string)($_SESSION['analytics_visitor_id'] ?? '');
        set_authenticated_session($user);
        WebsiteAnalyticsService::associateGuestSession($pdo, (int)$user['id'], $visitorId, $guestSessionId);
        WebsiteAnalyticsService::recordLogin($pdo, (int)$user['id'], $visitorId);
        audit(null, 'customer.signup', $email, 'Customer account created with email and password');
        respond(['user' => public_user(current_user())], 201);
    }

    public static function customerLogout(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
         require_write(); $actor=current_user(); if($actor) audit($actor,'customer.logout',(string)$actor['id'],'Customer signed out'); end_session(); respond(['ok'=>true]);
    }

    public static function customerMe(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
         $user=current_user(); respond(['user'=>$user && $user['role']==='customer'?public_user($user):null]);
    }

    public static function customerProfile(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['customer']); $name=trim((string)($input['name'] ?? $user['full_name'])); $email=strtolower(trim((string)($input['email'] ?? $user['email']))); $phone=trim((string)($input['contact'] ?? $input['phone'] ?? $user['phone'])); $address=trim((string)($input['address'] ?? $user['address']));
                if (mb_strlen($name)<2 || !valid_email($email)) fail(422,'Enter a valid name and email address.');
                if (mb_strlen($address)>500) fail(422,'Address must be 500 characters or fewer.');
                try {$pdo->prepare('UPDATE users SET full_name=?,email=?,phone=?,address=? WHERE id=?')->execute([$name,$email,$phone,$address,$user['id']]);} catch(PDOException $e) {if((string)$e->getCode()==='23000') fail(409,'That email is already in use.'); throw $e;}
                respond(['user'=>public_user(current_user())]);
    }

    public static function customerPassword(array $ctx): void
    {
        extract($ctx, EXTR_SKIP);
                require_write(); $user=require_user(['customer']);
                $current=(string)($input['currentPassword']??''); $next=(string)($input['password']??'');
                $stmt=$pdo->prepare('SELECT password_hash FROM users WHERE id=?'); $stmt->execute([$user['id']]);
                if(!password_verify($current,(string)$stmt->fetchColumn())) fail(403,'Your current password is incorrect.');
                if(mb_strlen($next)<8||!preg_match('/[A-Za-z]/',$next)||!preg_match('/[0-9]/',$next)) fail(422,'Choose a password with at least 8 characters, a letter, and a number.');
                $pdo->prepare('UPDATE users SET password_hash=? WHERE id=?')->execute([password_hash($next,PASSWORD_DEFAULT),$user['id']]);
                session_regenerate_id(true);
                $_SESSION['user_id'] = (int)$user['id'];
                $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
                audit($user,'customer.password',(string)$user['id'],'Customer password changed'); respond(['ok'=>true]);
    }

}
