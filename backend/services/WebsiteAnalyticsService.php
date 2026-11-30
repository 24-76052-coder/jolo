<?php
declare(strict_types=1);

final class WebsiteAnalyticsService
{
    private static function eventKey(): string
    {
        return sprintf(
            '%08x-%04x-%04x-%04x-%012x',
            random_int(0, 0xffffffff),
            random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0xffff),
            random_int(0, 0xffffffffffff)
        );
    }

    /** Record a customer sign-in from the server. */
    public static function recordLogin(PDO $pdo, int $customerId, string $visitorId): void
    {
        if ($customerId <= 0 || !preg_match('/^[a-f0-9-]{36}$/', $visitorId)) return;
        try {
            $pdo->prepare("INSERT IGNORE INTO website_analytics_events (visitor_id,customer_id,session_id,event_key,event_type) VALUES (?,?,?,?,'customer_login')")
                ->execute([$visitorId, $customerId, session_id() ?: null, self::eventKey()]);
        } catch (PDOException $error) {
            if (!str_contains(strtolower($error->getMessage()), 'website_analytics_events')) throw $error;
        }
    }

    public static function associateGuestSession(PDO $pdo, int $customerId, string $visitorId, string $sessionId): void
    {
        if (!preg_match('/^[a-f0-9-]{36}$/', $visitorId) || $sessionId === '') return;
        try { $pdo->prepare('UPDATE website_analytics_events SET customer_id=? WHERE visitor_id=? AND session_id=? AND customer_id IS NULL')->execute([$customerId,$visitorId,$sessionId]); }
        catch (PDOException $error) { if (!str_contains(strtolower($error->getMessage()), 'website_analytics_events')) throw $error; }
    }

    public static function record(PDO $pdo, array $input, ?array $user): void
    {
        $types = ['website_visit','product_view','product_interest','add_to_cart','customer_login'];
        $type = (string)($input['eventType'] ?? '');
        $visitor = strtolower(trim((string)($input['visitorId'] ?? '')));
        $eventKey = strtolower(trim((string)($input['eventKey'] ?? '')));
        if (!in_array($type, $types, true)) fail(422, 'Choose a supported website event.');
        if (!preg_match('/^[a-f0-9-]{36}$/', $visitor) || !preg_match('/^[a-f0-9-]{36}$/', $eventKey)) fail(422, 'The analytics event is invalid.');
        $productCode = trim((string)($input['productId'] ?? ''));
        $productId = null;
        if (in_array($type, ['product_view','product_interest','add_to_cart'], true) && $productCode === '') fail(422, 'A product is required for this event.');
        if ($productCode !== '') {
            $check = $pdo->prepare("SELECT id FROM products WHERE product_code=? AND product_status='active'");
            $check->execute([mb_substr($productCode,0,80)]);
            $productId = $check->fetchColumn();
            if (!$productId) fail(404, 'Product not found.');
            $productId=(int)$productId;
        }
        $page = trim((string)($input['pageUrl'] ?? ''));
        $page = $page === '' ? null : mb_substr(preg_replace('/[?#].*$/', '', $page) ?? '', 0, 500);
        $customerId = $user && ($user['role'] ?? '') === 'customer' ? (int)$user['id'] : null;
        $_SESSION['analytics_visitor_id'] = $visitor;
        try {
            $stmt = $pdo->prepare('INSERT IGNORE INTO website_analytics_events (visitor_id,customer_id,session_id,event_key,event_type,product_id,page_url) VALUES (?,?,?,?,?,?,?)');
            $stmt->execute([$visitor,$customerId,session_id() ?: null,$eventKey,$type,$productId,$page]);
        } catch (PDOException $error) {
            // Tracking must not take down the customer action if a migration has not run yet.
            if (str_contains(strtolower($error->getMessage()), 'website_analytics_events')) return;
            throw $error;
        }
    }

    public static function completedOrder(PDO $pdo, int $orderId, ?int $customerId): void
    {
        $stmt = $pdo->prepare('SELECT visitor_id FROM website_analytics_events WHERE order_id=? AND event_type=\'order_completed\' LIMIT 1');
        try { $stmt->execute([$orderId]); } catch (PDOException $error) { return; }
        if ($stmt->fetchColumn()) return;
        $find = $pdo->prepare('SELECT visitor_id FROM orders WHERE id=? LIMIT 1');
        try { $find->execute([$orderId]); } catch (PDOException $error) { return; } // orders.visitor_id may not exist before migration
        $visitorId = $find->fetchColumn() ?: null;
        // A completed sale joins only to the visitor session that created its online order.
        if (!$visitorId) return;
        $visitorSession = null;
        try {
            $session = $pdo->prepare('SELECT session_id FROM website_analytics_events WHERE visitor_id=? AND session_id IS NOT NULL ORDER BY created_at LIMIT 1');
            $session->execute([$visitorId]);
            $visitorSession = $session->fetchColumn() ?: null;
        } catch (PDOException $error) {
            if (!str_contains(strtolower($error->getMessage()), 'website_analytics_events')) throw $error;
        }
        try {
            $pdo->prepare("INSERT IGNORE INTO website_analytics_events (visitor_id,customer_id,session_id,event_key,event_type,order_id) VALUES (?,?,?,?,'order_completed',?)")
                ->execute([$visitorId,$customerId,$visitorSession,self::eventKey(),$orderId]);
        } catch (PDOException $error) {
            if (!str_contains(strtolower($error->getMessage()), 'website_analytics_events')) throw $error;
        }
    }
}
