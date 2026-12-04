<?php
declare(strict_types=1);

/**
 * CLI helper: generate one year of realistic demo sales for Trippers Coffee.
 *
 * The data is intentionally seasonal:
 *   - Dry season (Dec-May) is stronger than the rainy season (Jun-Nov).
 *   - Jan-Apr and Jul-Aug are the peak months inside their seasons.
 *   - Daily revenue is random but follows the seasonal, weekday, payday,
 *     weather, and holiday expectations.
 *
 * Usage:
 *   php backend/scripts/seed_demo_year.php --dry-run
 *   php backend/scripts/seed_demo_year.php --clean
 *   php backend/scripts/seed_demo_year.php --clean --with-analytics
 *
 * Options:
 *   --from=YYYY-MM-DD     First day (default 2025-12-01)
 *   --to=YYYY-MM-DD       Last day (default 2026-11-28)
 *   --base-orders=N       Average orders per normal day (default 18.5)
 *   --seed=N              Deterministic random seed (default 20261129)
 *   --dry-run             Generate and print the summary without writing
 *   --clean               Remove previously generated demo rows first
 *   --no-expenses         Do not create demo expense records
 *   --with-analytics      Also create website funnel events
 *   --csv-dir=PATH        CSV output directory (default database/seeds)
 *   --help                Show this help
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit("Not found.\n");
}

date_default_timezone_set('Asia/Manila');

final class DemoYearSeeder
{
    private const ORDER_MARKER = 'DEMO-YEAR-';
    private const EXPENSE_MARKER = '[DEMO]';
    private const ANALYTICS_VISITOR_PREFIX = 'deadbeef-';

    private PDO $pdo;
    private DateTimeImmutable $from;
    private DateTimeImmutable $to;
    private float $baseOrders;
    private int $seed;
    private bool $withExpenses;
    private bool $withAnalytics;
    private string $csvDir;

    private float $taxRate = 0.08;
    private float $deliveryFee = 60.0;
    private ?int $adminId = null;
    private ?int $cashierId = null;

    /** @var array<int,array<string,mixed>> */
    private array $products = [];

    /** @var array<int,array<string,mixed>> */
    private array $customers = [];

    /** @var array<string,mixed>|null */
    private ?array $existingCustomer = null;

    /** @var array<string,bool> */
    private array $usedOrderNumbers = [];

    /** @var array<int,array<string,mixed>> */
    private array $orders = [];

    /** @var array<string,array<string,mixed>> */
    private array $daily = [];

    /** @var array<string,array<string,mixed>> */
    private array $monthly = [];

    /** @var array<string,array<string,mixed>> */
    private array $weekly = [];

    /** @var array<int,array<string,mixed>> */
    private array $expenses = [];

    /** @var array<int,string> */
    private array $visitorPool = [];

    /** @var array<int,string> */
    private array $browserPool = [];

    private ?float $gaussSpare = null;
    private int $orderSequence = 0;

    public function __construct(PDO $pdo, array $options)
    {
        $this->pdo = $pdo;
        $this->from = new DateTimeImmutable((string)$options['from'] . ' 00:00:00');
        $this->to = new DateTimeImmutable((string)$options['to'] . ' 23:59:59');
        $this->baseOrders = (float)$options['base_orders'];
        $this->seed = (int)$options['seed'];
        $this->withExpenses = (bool)$options['with_expenses'];
        $this->withAnalytics = (bool)$options['with_analytics'];
        $this->csvDir = (string)$options['csv_dir'];

        if ($this->from > $this->to) {
            throw new RuntimeException('The start date must be before the end date.');
        }
        $days = (int)$this->from->diff($this->to)->days + 1;
        if ($days < 30 || $days > 400) {
            throw new RuntimeException('Choose a range between 30 and 400 days.');
        }
        if ($this->baseOrders < 1 || $this->baseOrders > 200) {
            throw new RuntimeException('Base orders must be between 1 and 200.');
        }

        mt_srand($this->seed);
    }

    public function run(bool $dryRun, bool $clean): array
    {
        $this->loadSettings();
        $this->loadProducts();
        $this->loadCustomers();

        if ($clean && !$dryRun) {
            $this->cleanDemoData();
        }

        $this->loadExistingOrderNumbers();
        $this->generateOrders();
        if ($this->withExpenses) {
            $this->generateExpenses();
        }

        if (!$dryRun) {
            $this->insertAll();
            if ($this->withAnalytics) {
                $this->insertAnalytics();
            }
            $this->writeCsv();
        }

        return $this->summary();
    }

    private function loadSettings(): void
    {
        $row = $this->pdo->query("SELECT setting_value FROM system_settings WHERE setting_key='store'")->fetchColumn();
        if (is_string($row) && $row !== '') {
            $store = json_decode($row, true);
            if (is_array($store)) {
                $this->taxRate = max(0.0, min(1.0, (float)($store['taxRate'] ?? 0.08)));
                $this->deliveryFee = max(0.0, (float)($store['deliveryFee'] ?? 60));
            }
        }

        $admin = $this->pdo->query("SELECT id FROM users WHERE role='admin' AND account_status='active' ORDER BY id LIMIT 1")->fetchColumn();
        $cashier = $this->pdo->query("SELECT id FROM users WHERE role='cashier' AND account_status='active' ORDER BY id LIMIT 1")->fetchColumn();
        $this->adminId = $admin ? (int)$admin : null;
        $this->cashierId = $cashier ? (int)$cashier : null;
    }

    private function loadProducts(): void
    {
        $stmt = $this->pdo->query(
            "SELECT p.id,p.product_code,p.name,p.price,c.name category,p.best_seller,p.featured
             FROM products p
             JOIN categories c ON c.id=p.category_id
             WHERE p.product_status='active' AND p.availability=1 AND p.price>0
             ORDER BY p.id"
        );

        foreach ($stmt->fetchAll() as $row) {
            $group = $this->productGroup((string)$row['category']);
            $weight = 1.0;
            if ((int)$row['best_seller'] === 1) {
                $weight *= 2.0;
            }
            if ((int)$row['featured'] === 1) {
                $weight *= 1.4;
            }
            $price = (float)$row['price'];
            if ($price <= 49) {
                $weight *= 1.25;
            } elseif ($price <= 59) {
                $weight *= 1.10;
            } elseif ($price <= 69) {
                $weight *= 0.95;
            } elseif ($price <= 79) {
                $weight *= 0.80;
            } else {
                $weight *= 0.85;
            }
            $weight *= 0.75 + $this->randomFloat() * 0.50;

            $this->products[] = [
                'id' => (int)$row['id'],
                'code' => (string)$row['product_code'],
                'name' => (string)$row['name'],
                'price' => $price,
                'group' => $group,
                'weight' => $weight,
            ];
        }

        if (count($this->products) < 5) {
            throw new RuntimeException('At least five active, available products are required.');
        }
    }

    private function productGroup(string $category): string
    {
        $category = strtoupper($category);
        if (str_contains($category, 'PREMIUM')) {
            return 'premium';
        }
        if (str_contains($category, 'NON-COFFEE')) {
            return 'noncoffee';
        }
        if (str_contains($category, 'FRAPPE')) {
            return 'frappe';
        }
        if (str_contains($category, 'UBE')) {
            return 'ube';
        }
        if (str_contains($category, 'MATCHA')) {
            return 'matcha';
        }
        return 'coffee';
    }

    private function loadCustomers(): void
    {
        $names = [
            'Alyssa Marie Bautista', 'John Paul Dela Cruz', 'Kaye Ann Mercado', 'Mark Anthony Reyes',
            'Angeline Grace Santos', 'Christian Jay Lopez', 'Patricia Nicole Garcia', 'Joshua Emmanuel Ramos',
            'Bea Clarisse Mendoza', 'Daniel Luis Aquino', 'Hannah Mae Villanueva', 'Miguel Angelo Torres',
            'Sofia Isabel Castillo', 'Rafael Antonio Flores', 'Camille Joy Navarro', 'Gabriel Dominic Perez',
            'Trisha Anne Rivera', 'Kenneth Ryan Gonzales', 'Mikaela Rose Fernandez', 'Adrian Carlo Salazar',
            'Jasmine Faith Morales', 'Paolo Miguel Roxas', 'Erika Mae Alcantara', 'Jerome Patrick Lim',
            'Andrea Nicole Velasco', 'Ferdinand John Cruz', 'Liza Marie Manalo', 'Renz Aldrin Cabrera',
            'Charmaine Joy Padilla', 'Jayson Robert Santiago', 'Nicole Anne Valdez', 'Alfonso Miguel Herrera',
            'Katrina Bianca Silva', 'Christian Dave Arellano', 'Marielle Therese Diaz', 'Jomar Vincent Luna',
            'Shaira Mae Domingo', 'Carlo Emmanuel Navarro', 'Kimberly Rose Aguirre', 'Lloyd Anthony Marquez',
            'Ella Marie Soriano', 'Rico James Andal', 'Dianne Patricia Evangelista', 'Bryan Christopher Ramos',
            'Clarisse Anne Villamor', 'Nico Angelo Magbanua', 'Aira Mae Hernandez', 'Julius Caesar Mendoza',
        ];
        $barangays = [
            'Brgy. Mataas na Lupa, Lipa City, Batangas',
            'Brgy. Sabang, Lipa City, Batangas',
            'Brgy. Balintawak, Lipa City, Batangas',
            'Brgy. Tambo, Lipa City, Batangas',
            'Brgy. San Carlos, Lipa City, Batangas',
            'Brgy. 7, Lipa City, Batangas',
            'Brgy. Marauoy, Lipa City, Batangas',
            'Brgy. Bugtong na Pulo, Lipa City, Batangas',
            'Brgy. Inosloban, Lipa City, Batangas',
            'Brgy. Lodlod, Lipa City, Batangas',
            'Brgy. Talisay, Lipa City, Batangas',
            'Brgy. Banaybanay, Lipa City, Batangas',
        ];

        $existing = $this->pdo->query(
            "SELECT id,full_name,email,phone,address FROM users
             WHERE role='customer' AND account_status='active' ORDER BY id LIMIT 1"
        )->fetch();
        if ($existing) {
            $this->existingCustomer = [
                'id' => (int)$existing['id'],
                'full_name' => (string)$existing['full_name'],
                'email' => (string)$existing['email'],
                'phone' => (string)($existing['phone'] ?? ''),
                'address' => (string)($existing['address'] ?? $barangays[0]),
            ];
        }

        $existingCount = 18;
        foreach ($names as $index => $name) {
            if ($index < $existingCount) {
                $joined = $this->randomDate('2025-01-05', '2025-11-28', 8, 19);
            } else {
                $joined = $this->randomDate('2025-12-01', '2026-10-15', 8, 19);
            }

            $this->customers[] = [
                'full_name' => $name,
                'email' => $this->demoEmail($name, $index),
                'phone' => $this->demoPhone(),
                'address' => $barangays[$index % count($barangays)],
                'joined_at' => $joined,
                'loyalty' => 1.0 + $this->randomFloat() * 2.0,
                'db_id' => null,
            ];
        }
    }

    private function loadExistingOrderNumbers(): void
    {
        foreach ($this->pdo->query('SELECT order_number FROM orders')->fetchAll(PDO::FETCH_COLUMN) as $number) {
            $this->usedOrderNumbers[(string)$number] = true;
        }
    }

    private function generateOrders(): void
    {
        $days = (int)$this->from->diff($this->to)->days + 1;
        $cursor = $this->from->setTime(0, 0, 0);

        for ($dayIndex = 0; $dayIndex < $days; $dayIndex++) {
            $date = $cursor;
            $month = (int)$date->format('n');
            $profile = $this->monthProfile($month);
            $isRainyDay = $this->randomFloat() < ($profile['season'] === 'Rainy' ? 0.34 : 0.08);
            $count = $this->dailyOrderCount($date, $profile, $isRainyDay, $dayIndex, $days);

            $dayKey = $date->format('Y-m-d');
            $monthKey = $date->format('Y-m');
            $weekKey = $date->format('o-W');

            $this->daily[$dayKey] = [
                'date' => $dayKey,
                'month' => $monthKey,
                'season' => $profile['season'],
                'peak' => $profile['peak'] ? 1 : 0,
                'orders' => 0,
                'completed_orders' => 0,
                'cancelled_orders' => 0,
                'items' => 0,
                'subtotal' => 0.0,
                'tax' => 0.0,
                'delivery' => 0.0,
                'revenue' => 0.0,
                'rainy_day' => $isRainyDay ? 1 : 0,
            ];
            $this->monthly[$monthKey] ??= [
                'month' => $monthKey,
                'label' => $date->format('M Y'),
                'season' => $profile['season'],
                'peak' => $profile['peak'] ? 1 : 0,
                'orders' => 0,
                'completed_orders' => 0,
                'cancelled_orders' => 0,
                'items' => 0,
                'revenue' => 0.0,
                'expenses' => 0.0,
            ];
            $this->weekly[$weekKey] ??= [
                'week' => $weekKey,
                'start' => $date->modify('monday this week')->format('Y-m-d'),
                'orders' => 0,
                'revenue' => 0.0,
            ];

            $dayOrders = [];
            for ($i = 0; $i < $count; $i++) {
                $order = $this->makeOrder($date, $profile, $isRainyDay);
                $dayOrders[] = $order;
                $this->orders[] = $order;
            }
            usort($dayOrders, static fn(array $a, array $b): int => $a['ts'] <=> $b['ts']);

            foreach ($dayOrders as $order) {
                $this->daily[$dayKey]['orders']++;
                $this->monthly[$monthKey]['orders']++;
                if ($order['recognized']) {
                    $this->daily[$dayKey]['completed_orders']++;
                    $this->daily[$dayKey]['items'] += $order['item_count'];
                    $this->daily[$dayKey]['subtotal'] += $order['subtotal'];
                    $this->daily[$dayKey]['tax'] += $order['tax_amount'];
                    $this->daily[$dayKey]['delivery'] += $order['delivery_fee'];
                    $this->daily[$dayKey]['revenue'] += $order['total_amount'];
                    $this->monthly[$monthKey]['completed_orders']++;
                    $this->monthly[$monthKey]['items'] += $order['item_count'];
                    $this->monthly[$monthKey]['revenue'] += $order['total_amount'];
                    $this->weekly[$weekKey]['orders']++;
                    $this->weekly[$weekKey]['revenue'] += $order['total_amount'];
                } else {
                    $this->daily[$dayKey]['cancelled_orders']++;
                    $this->monthly[$monthKey]['cancelled_orders']++;
                }
            }

            $cursor = $cursor->modify('+1 day');
        }
    }

    private function makeOrder(DateTimeImmutable $date, array $profile, bool $isRainyDay): array
    {
        $this->orderSequence++;
        $channel = $this->randomFloat() < 0.36 ? 'online' : 'pos';
        $hour = $this->orderHour($channel);
        $minute = mt_rand(0, 59);
        $second = mt_rand(0, 59);
        $ts = $date->setTime($hour, $minute, $second)->getTimestamp();
        $createdAt = date('Y-m-d H:i:s', $ts);

        $customer = $this->customerForOrder($date, $channel);
        $fulfillment = $channel === 'online' && $this->randomFloat() < 0.22 ? 'Delivery' : 'Pickup';
        $maxSubtotal = $fulfillment === 'Delivery' ? 170.0 : 230.0;
        $items = $this->makeItems($channel, $profile, $isRainyDay, $maxSubtotal);
        $subtotal = 0.0;
        $itemCount = 0;
        foreach ($items as $item) {
            $subtotal += $item['subtotal'];
            $itemCount += $item['quantity'];
        }
        $subtotal = round($subtotal, 2);
        $tax = round($subtotal * $this->taxRate, 2);
        $delivery = $fulfillment === 'Delivery' ? round($this->deliveryFee, 2) : 0.0;
        $total = round($subtotal + $tax + $delivery, 2);

        $cancelled = $this->randomFloat() < 0.015;
        $status = $cancelled ? 'Cancelled' : ($channel === 'online' ? 'Delivered' : 'Completed');
        $payment = $this->makePayment($channel, $total, $ts, $cancelled);
        $recognized = !$cancelled && $payment['payment_status'] === 'paid';

        $note = null;
        if ($this->randomFloat() < 0.08) {
            $notes = [
                'Less ice', 'Extra shot', 'No sugar', 'For here', 'Takeout',
                'Please call upon arrival', 'Office order', 'Birthday order',
                'Split into two cups', 'Oat milk if available',
            ];
            $note = $notes[array_rand($notes)];
        }

        $visitorId = null;
        if ($channel === 'online') {
            if ($this->visitorPool && $this->randomFloat() < 0.18) {
                $visitorId = $this->visitorPool[array_rand($this->visitorPool)];
            } else {
                $visitorId = $this->demoUuid();
                $this->visitorPool[] = $visitorId;
            }
        }

        return [
            'order_number' => $this->nextOrderNumber($date),
            'idempotency_key' => sprintf(
                '%s%s-%06d-%04X',
                self::ORDER_MARKER,
                $date->format('Ymd'),
                $this->orderSequence,
                mt_rand(0, 0xFFFF)
            ),
            'customer_index' => $customer['customer_index'],
            'existing_customer_id' => $customer['existing_customer_id'],
            'cashier_id' => $channel === 'pos' ? $this->cashierId : null,
            'channel' => $channel,
            'customer_name' => $customer['name'],
            'customer_email' => $customer['email'],
            'customer_phone' => $customer['phone'],
            'fulfillment' => $fulfillment,
            'delivery_address' => $fulfillment === 'Delivery' ? $customer['address'] : null,
            'order_note' => $note,
            'subtotal' => $subtotal,
            'tax_amount' => $tax,
            'delivery_fee' => $delivery,
            'total_amount' => $total,
            'order_status' => $status,
            'visitor_id' => $visitorId,
            'created_at' => $createdAt,
            'updated_at' => date('Y-m-d H:i:s', $ts + mt_rand(5, 50) * 60),
            'items' => $items,
            'item_count' => $itemCount,
            'payment' => $payment,
            'recognized' => $recognized,
            'date' => $date->format('Y-m-d'),
            'month' => $date->format('Y-m'),
            'season' => $profile['season'],
            'is_peak' => $profile['peak'],
            'ts' => $ts,
        ];
    }

    private function customerForOrder(DateTimeImmutable $date, string $channel): array
    {
        $eligible = [];
        $weights = [];
        foreach ($this->customers as $index => $customer) {
            if ($customer['joined_at'] <= $date) {
                $eligible[] = $index;
                $weights[] = $customer['loyalty'];
            }
        }

        if ($channel === 'online') {
            if ($this->existingCustomer && $this->randomFloat() < 0.08) {
                return [
                    'customer_index' => null,
                    'existing_customer_id' => $this->existingCustomer['id'],
                    'name' => $this->existingCustomer['full_name'],
                    'email' => $this->existingCustomer['email'],
                    'phone' => $this->existingCustomer['phone'],
                    'address' => $this->existingCustomer['address'],
                ];
            }
            if ($eligible) {
                $index = $this->pickIndex($weights);
                $customer = $this->customers[$eligible[$index]];
                return [
                    'customer_index' => $eligible[$index],
                    'existing_customer_id' => null,
                    'name' => $customer['full_name'],
                    'email' => $customer['email'],
                    'phone' => $customer['phone'],
                    'address' => $customer['address'],
                ];
            }
            if ($this->existingCustomer) {
                return [
                    'customer_index' => null,
                    'existing_customer_id' => $this->existingCustomer['id'],
                    'name' => $this->existingCustomer['full_name'],
                    'email' => $this->existingCustomer['email'],
                    'phone' => $this->existingCustomer['phone'],
                    'address' => $this->existingCustomer['address'],
                ];
            }
        }

        if ($eligible && $this->randomFloat() < 0.28) {
            $index = $this->pickIndex($weights);
            $customer = $this->customers[$eligible[$index]];
            return [
                'customer_index' => null,
                'existing_customer_id' => null,
                'name' => $customer['full_name'],
                'email' => null,
                'phone' => null,
                'address' => $customer['address'],
            ];
        }

        $walkIns = [
            'Walk-in guest', 'Walk-in guest', 'Walk-in guest', 'Walk-in guest',
            'Walk-in guest', 'Student', 'Office staff', 'Regular customer',
            'Barkada', 'Couple', 'Family',
        ];
        return [
            'customer_index' => null,
            'existing_customer_id' => null,
            'name' => $walkIns[array_rand($walkIns)],
            'email' => null,
            'phone' => null,
            'address' => null,
        ];
    }

    private function makeItems(string $channel, array $profile, bool $isRainyDay, float $maxSubtotal = 230.0): array
    {
        $lineWeights = $channel === 'online'
            ? [1 => 0.54, 2 => 0.30, 3 => 0.13, 4 => 0.03]
            : [1 => 0.68, 2 => 0.23, 3 => 0.07, 4 => 0.02];
        $lineCount = (int)$this->pickKey($lineWeights);

        $items = [];
        $used = [];
        $subtotal = 0.0;
        for ($line = 0; $line < $lineCount; $line++) {
            $pool = $this->products;
            if ($lineCount >= 3) {
                $cheap = array_values(array_filter($pool, static fn(array $p): bool => $p['price'] <= 69));
                if ($cheap) {
                    $pool = $cheap;
                }
            }
            if ($lineCount >= 4) {
                $cheaper = array_values(array_filter($pool, static fn(array $p): bool => $p['price'] <= 59));
                if ($cheaper) {
                    $pool = $cheaper;
                }
            }

            $available = array_values(array_filter($pool, static fn(array $p): bool => !isset($used[$p['id']])));
            if (!$available) {
                $available = $pool;
            }
            $product = $this->pickProduct($available, $profile, $isRainyDay);
            $used[$product['id']] = true;

            $quantityWeights = [1 => 0.82, 2 => 0.15, 3 => 0.03];
            $quantity = (int)$this->pickKey($quantityWeights);
            $lineSubtotal = round($product['price'] * $quantity, 2);
            $subtotal += $lineSubtotal;

            $itemNotes = null;
            if ($this->randomFloat() < 0.06) {
                $itemNotes = ['Less ice', 'Extra shot', 'No sugar', 'Oat milk'][array_rand(['Less ice', 'Extra shot', 'No sugar', 'Oat milk'])];
            }

            $items[] = [
                'product_id' => $product['id'],
                'product_name' => $product['name'],
                'quantity' => $quantity,
                'unit_price' => $product['price'],
                'subtotal' => $lineSubtotal,
                'options_json' => '[]',
                'notes' => $itemNotes,
            ];
        }

        $subtotal = round($subtotal, 2);
        while ($subtotal > $maxSubtotal && count($items) > 1) {
            $last = array_pop($items);
            $subtotal = round($subtotal - $last['subtotal'], 2);
        }
        if ($subtotal > $maxSubtotal && count($items) === 1) {
            $items[0]['quantity'] = 1;
            $items[0]['subtotal'] = $items[0]['unit_price'];
            $subtotal = $items[0]['unit_price'];
        }

        return $items;
    }

    private function pickProduct(array $pool, array $profile, bool $isRainyDay): array
    {
        $weights = [];
        foreach ($pool as $product) {
            $weight = (float)$product['weight'] * $this->groupMultiplier($product['group'], $profile, $isRainyDay);
            $weights[] = max(0.01, $weight);
        }
        return $pool[$this->pickIndex($weights)];
    }

    private function groupMultiplier(string $group, array $profile, bool $isRainyDay): float
    {
        $dry = $profile['season'] === 'Dry';
        $multiplier = match ($group) {
            'coffee' => $dry ? 0.90 : 1.15,
            'noncoffee' => $dry ? 1.15 : 0.85,
            'frappe' => $dry ? 1.20 : 0.75,
            'matcha' => $dry ? 1.10 : 0.90,
            'ube' => $dry ? 1.05 : 0.90,
            'premium' => $dry ? 1.00 : 0.90,
            default => 1.00,
        };
        if ($isRainyDay) {
            $multiplier *= match ($group) {
                'coffee' => 1.20,
                'frappe' => 0.80,
                'noncoffee' => 0.90,
                default => 1.00,
            };
        }
        return $multiplier;
    }

    private function makePayment(string $channel, float $total, int $ts, bool $cancelled): array
    {
        $methodWeights = $channel === 'online'
            ? ['GCash' => 0.45, 'Maya' => 0.15, 'Card' => 0.15, 'Cash' => 0.25]
            : ['Cash' => 0.55, 'GCash' => 0.30, 'Maya' => 0.08, 'Card' => 0.07];
        $method = (string)$this->pickKey($methodWeights);

        $paid = false;
        $amountPaid = 0.0;
        $change = 0.0;
        $paidAt = null;
        $providerStatus = null;

        if ($cancelled) {
            if ($method !== 'Cash' && $this->randomFloat() < 0.55) {
                $paid = true;
                $amountPaid = $total;
                $paidAt = date('Y-m-d H:i:s', $ts + mt_rand(1, 5) * 60);
                $providerStatus = 'refunded';
            }
        } else {
            $paid = true;
            if ($method === 'Cash') {
                $rounded = (float)(ceil($total / 20) * 20);
                $amountPaid = $this->randomFloat() < 0.70 ? $rounded : $total;
                $change = round($amountPaid - $total, 2);
            } else {
                $amountPaid = $total;
            }
            $paidAt = date('Y-m-d H:i:s', $ts + mt_rand(0, 4) * 60);
            $providerStatus = 'paid';
        }

        $reference = sprintf('TRX%s%08X', date('ymd', $ts), mt_rand(0, 0x7FFFFFFF));
        $provider = in_array($method, ['GCash', 'Maya', 'Card'], true) ? 'PayMongo' : null;
        $providerRef = $provider ? sprintf('PAY-%s-%06X', date('ymd', $ts), mt_rand(0, 0xFFFFFF)) : null;

        return [
            'payment_method' => $method,
            'payment_provider' => $provider,
            'provider_reference' => $providerRef,
            'provider_status' => $providerStatus,
            'amount_paid' => round($amountPaid, 2),
            'change_amount' => round($change, 2),
            'payment_status' => $cancelled ? ($paid ? 'refunded' : 'failed') : 'paid',
            'transaction_reference' => $reference,
            'paid_at' => $paidAt,
            'created_at' => date('Y-m-d H:i:s', $ts + 60),
            'updated_at' => date('Y-m-d H:i:s', $ts + 60),
        ];
    }

    private function nextOrderNumber(DateTimeImmutable $date): string
    {
        $sequence = $this->orderSequence;
        do {
            $value = ($this->seed * 2654435761 + $sequence * 2246822519) & 0xFFFFFF;
            $number = '#' . $date->format('ymd') . sprintf('%06X', $value);
            $sequence++;
        } while (isset($this->usedOrderNumbers[$number]));
        $this->usedOrderNumbers[$number] = true;
        return $number;
    }

    private function dailyOrderCount(DateTimeImmutable $date, array $profile, bool $isRainyDay, int $dayIndex, int $days): int
    {
        $weekday = (int)$date->format('N');
        $weekdayFactor = [1 => 0.90, 2 => 0.92, 3 => 0.95, 4 => 1.00, 5 => 1.14, 6 => 1.28, 7 => 1.10][$weekday];
        $progress = $days > 1 ? $dayIndex / ($days - 1) : 0.0;
        $trend = 0.94 + 0.12 * $progress;
        $holiday = $this->holidayFactor($date);
        $weather = $isRainyDay
            ? 0.80 + $this->randomFloat() * 0.12
            : 0.94 + $this->randomFloat() * 0.18;
        $noise = exp($this->gauss() * 0.11);

        $mean = $this->baseOrders * $profile['factor'] * $weekdayFactor * $trend * $holiday * $weather * $noise;
        return max(5, min(80, (int)round($mean)));
    }

    private function holidayFactor(DateTimeImmutable $date): float
    {
        $key = $date->format('m-d');
        $factor = match ($key) {
            '12-24' => 0.85,
            '12-25' => 0.70,
            '12-31' => 1.15,
            '01-01' => 0.65,
            '01-02' => 0.85,
            '02-14' => 1.35,
            '04-02', '04-03', '04-04' => 0.88,
            '05-01' => 1.08,
            '06-12' => 1.05,
            '08-21' => 1.10,
            '11-01', '11-02' => 1.05,
            '12-08' => 1.10,
            default => 1.00,
        };

        $day = (int)$date->format('j');
        if (in_array($day, [15, 30, 31], true)) {
            $factor *= 1.12;
        } elseif (in_array($day, [14, 29], true)) {
            $factor *= 1.05;
        }

        if ($date->format('m') === '12' && $day >= 16 && $day <= 23) {
            $factor *= 1.10;
        }

        return $factor;
    }

    private function monthProfile(int $month): array
    {
        return match ($month) {
            12 => ['season' => 'Dry', 'peak' => false, 'factor' => 1.20],
            1 => ['season' => 'Dry', 'peak' => true, 'factor' => 1.35],
            2 => ['season' => 'Dry', 'peak' => true, 'factor' => 1.40],
            3 => ['season' => 'Dry', 'peak' => true, 'factor' => 1.35],
            4 => ['season' => 'Dry', 'peak' => true, 'factor' => 1.45],
            5 => ['season' => 'Dry', 'peak' => false, 'factor' => 1.05],
            6 => ['season' => 'Rainy', 'peak' => false, 'factor' => 0.62],
            7 => ['season' => 'Rainy', 'peak' => true, 'factor' => 0.78],
            8 => ['season' => 'Rainy', 'peak' => true, 'factor' => 0.80],
            9 => ['season' => 'Rainy', 'peak' => false, 'factor' => 0.58],
            10 => ['season' => 'Rainy', 'peak' => false, 'factor' => 0.55],
            11 => ['season' => 'Rainy', 'peak' => false, 'factor' => 0.58],
            default => ['season' => 'Dry', 'peak' => false, 'factor' => 1.00],
        };
    }

    private function orderHour(string $channel): int
    {
        $weights = [
            6 => 1, 7 => 4, 8 => 7, 9 => 6, 10 => 5, 11 => 6,
            12 => 9, 13 => 8, 14 => 7, 15 => 7, 16 => 7, 17 => 8,
            18 => 7, 19 => 5, 20 => 3, 21 => 1,
        ];
        if ($channel === 'online') {
            foreach ([17, 18, 19, 20] as $hour) {
                $weights[$hour] += 2;
            }
        } else {
            foreach ([7, 8, 9, 12, 13, 14] as $hour) {
                $weights[$hour] += 1;
            }
        }
        return (int)$this->pickKey($weights);
    }

    private function generateExpenses(): void
    {
        foreach ($this->monthly as $monthKey => &$month) {
            $first = new DateTimeImmutable($monthKey . '-01 00:00:00');
            $last = $first->modify('last day of this month')->setTime(23, 59, 59);
            $revenue = (float)$month['revenue'];
            $isDry = $month['season'] === 'Dry';

            $this->addExpense($first->setDate((int)$first->format('Y'), (int)$first->format('n'), 1), 'rent', 8500.00, 'Monthly store rent');
            $this->addExpense($first->setDate((int)$first->format('Y'), (int)$first->format('n'), 5), 'internet', 1299.00, 'Fiber internet subscription');
            $this->addExpense(
                $first->setDate((int)$first->format('Y'), (int)$first->format('n'), 8),
                'electricity',
                round(2400 + $revenue * 0.010 + ($isDry ? 400 : 0) + $this->randomFloat() * 400 - 200, 2),
                'Monthly electricity bill'
            );
            $this->addExpense(
                $first->setDate((int)$first->format('Y'), (int)$first->format('n'), 8),
                'water',
                round(480 + $this->randomFloat() * 300, 2),
                'Monthly water bill'
            );

            $supplyTotal = round($revenue * 0.30, 2);
            $supplyDays = [3, 10, 17, 24];
            $supplyShares = [0.28, 0.26, 0.24, 0.22];
            $supplyDescriptions = [
                'Coffee beans, milk, and syrups',
                'Cups, lids, straws, and packaging',
                'Pastry and snack restock',
                'Bar supplies and cleaning materials',
            ];
            foreach ($supplyShares as $index => $share) {
                $day = min((int)$last->format('j'), $supplyDays[$index]);
                $this->addExpense(
                    $first->setDate((int)$first->format('Y'), (int)$first->format('n'), $day),
                    'supplies',
                    round($supplyTotal * $share, 2),
                    $supplyDescriptions[$index]
                );
            }

            $laborTotal = round($revenue * 0.12 + 5000, 2);
            $this->addExpense(
                $first->setDate((int)$first->format('Y'), (int)$first->format('n'), 15),
                'other',
                round($laborTotal * 0.5, 2),
                'Part-time staff wages (first half)'
            );
            $this->addExpense(
                $first->setDate((int)$first->format('Y'), (int)$first->format('n'), (int)$last->format('j')),
                'other',
                round($laborTotal * 0.5, 2),
                'Part-time staff wages (second half)'
            );

            if (in_array((int)$first->format('n'), [1, 4, 7, 10], true)) {
                $this->addExpense(
                    $first->setDate((int)$first->format('Y'), (int)$first->format('n'), 12),
                    'maintenance',
                    round(1800 + $this->randomFloat() * 1700, 2),
                    'Equipment preventive maintenance'
                );
            }

            $this->addExpense(
                $first->setDate((int)$first->format('Y'), (int)$first->format('n'), 20),
                'other',
                round(800 + $this->randomFloat() * 1000, 2),
                'Marketing, permits, and minor expenses'
            );
        }
        unset($month);

        foreach ($this->expenses as $expense) {
            $this->monthly[$expense['month']]['expenses'] += $expense['amount'];
        }
        foreach ($this->monthly as &$month) {
            $month['expenses'] = round((float)$month['expenses'], 2);
        }
        unset($month);
    }

    private function addExpense(DateTimeImmutable $date, string $category, float $amount, string $description): void
    {
        if ($date < $this->from || $date > $this->to) {
            return;
        }
        if ($amount <= 0) {
            return;
        }
        $this->expenses[] = [
            'category' => $category,
            'amount' => round($amount, 2),
            'description' => self::EXPENSE_MARKER . ' ' . $description,
            'expense_date' => $date->format('Y-m-d'),
            'created_at' => $date->format('Y-m-d') . ' 10:00:00',
            'month' => $date->format('Y-m'),
        ];
    }

    private function insertAll(): void
    {
        $this->pdo->beginTransaction();
        try {
            $userStmt = $this->pdo->prepare(
                'INSERT INTO users
                 (full_name,username,email,password_hash,phone,avatar,address,theme_id,preferences_json,cart_json,role,account_status,created_at,updated_at,last_login_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
            );
            $passwordHash = password_hash('Demo1234!', PASSWORD_DEFAULT);
            foreach ($this->customers as &$customer) {
                $createdAt = $customer['joined_at']->format('Y-m-d H:i:s');
                $userStmt->execute([
                    $customer['full_name'], null, $customer['email'], $passwordHash,
                    $customer['phone'], null, $customer['address'], 'espresso-gold',
                    '{"demo":true}', '[]', 'customer', 'active',
                    $createdAt, $createdAt, $createdAt,
                ]);
                $customer['db_id'] = (int)$this->pdo->lastInsertId();
            }
            unset($customer);

            $orderStmt = $this->pdo->prepare(
                'INSERT INTO orders
                 (order_number,idempotency_key,customer_id,cashier_id,channel,customer_name,customer_email,customer_phone,
                  fulfillment,delivery_address,order_note,subtotal,tax_amount,delivery_fee,total_amount,order_status,
                  visitor_id,created_at,updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
            );
            $itemStmt = $this->pdo->prepare(
                'INSERT INTO order_items
                 (order_id,product_id,product_name,quantity,unit_price,subtotal,options_json,notes)
                 VALUES (?,?,?,?,?,?,?,?)'
            );
            $paymentStmt = $this->pdo->prepare(
                'INSERT INTO payments
                 (order_id,payment_method,payment_provider,provider_reference,provider_status,amount_paid,change_amount,
                  payment_status,transaction_reference,paid_at,created_at,updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
            );

            foreach ($this->orders as &$order) {
                $customerId = $order['existing_customer_id'];
                if ($customerId === null && $order['customer_index'] !== null) {
                    $customerId = $this->customers[$order['customer_index']]['db_id'];
                }

                $orderStmt->execute([
                    $order['order_number'], $order['idempotency_key'], $customerId, $order['cashier_id'],
                    $order['channel'], $order['customer_name'], $order['customer_email'], $order['customer_phone'],
                    $order['fulfillment'], $order['delivery_address'], $order['order_note'],
                    $order['subtotal'], $order['tax_amount'], $order['delivery_fee'], $order['total_amount'],
                    $order['order_status'], $order['visitor_id'], $order['created_at'], $order['updated_at'],
                ]);
                $order['db_id'] = (int)$this->pdo->lastInsertId();

                foreach ($order['items'] as $item) {
                    $itemStmt->execute([
                        $order['db_id'], $item['product_id'], $item['product_name'], $item['quantity'],
                        $item['unit_price'], $item['subtotal'], $item['options_json'], $item['notes'],
                    ]);
                }

                $payment = $order['payment'];
                $paymentStmt->execute([
                    $order['db_id'], $payment['payment_method'], $payment['payment_provider'],
                    $payment['provider_reference'], $payment['provider_status'], $payment['amount_paid'],
                    $payment['change_amount'], $payment['payment_status'], $payment['transaction_reference'],
                    $payment['paid_at'], $payment['created_at'], $payment['updated_at'],
                ]);
            }
            unset($order);

            if ($this->expenses) {
                $expenseStmt = $this->pdo->prepare(
                    'INSERT INTO expenses (category,amount,description,expense_date,created_by,created_at,updated_at)
                     VALUES (?,?,?,?,?,?,?)'
                );
                foreach ($this->expenses as $expense) {
                    $expenseStmt->execute([
                        $expense['category'], $expense['amount'], $expense['description'],
                        $expense['expense_date'], $this->adminId, $expense['created_at'], $expense['created_at'],
                    ]);
                }
            }

            $this->pdo->commit();
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $error;
        }
    }

    private function insertAnalytics(): void
    {
        try {
            $this->pdo->query('SELECT 1 FROM website_analytics_events LIMIT 0');
        } catch (PDOException) {
            fwrite(STDOUT, "Analytics table not found; skipping website events.\n");
            return;
        }

        $stmt = $this->pdo->prepare(
            'INSERT IGNORE INTO website_analytics_events
             (visitor_id,customer_id,session_id,event_key,event_type,product_id,order_id,page_url,created_at)
             VALUES (?,?,?,?,?,?,?,?,?)'
        );

        $this->pdo->beginTransaction();
        try {
            foreach ($this->orders as $order) {
                if ($order['channel'] !== 'online' || empty($order['visitor_id']) || !$order['recognized']) {
                    continue;
                }
                $customerId = $order['existing_customer_id'];
                if ($customerId === null && $order['customer_index'] !== null) {
                    $customerId = $this->customers[$order['customer_index']]['db_id'];
                }
                $session = 'demo-sess-' . sprintf('%016X', mt_rand(0, 0x7FFFFFFF));
                $base = $order['ts'];
                $visitAt = date('Y-m-d H:i:s', $base - 1800);
                $stmt->execute([
                    $order['visitor_id'], $customerId, $session, $this->demoUuid(), 'website_visit',
                    null, null, '/website/menu.html', $visitAt,
                ]);

                $viewed = [];
                foreach (array_slice($order['items'], 0, 3) as $index => $item) {
                    if (isset($viewed[$item['product_id']])) {
                        continue;
                    }
                    $viewed[$item['product_id']] = true;
                    $stmt->execute([
                        $order['visitor_id'], $customerId, $session, $this->demoUuid(), 'product_view',
                        $item['product_id'], null, '/website/menu.html',
                        date('Y-m-d H:i:s', $base - 1500 + $index * 30),
                    ]);
                }

                $stmt->execute([
                    $order['visitor_id'], $customerId, $session, $this->demoUuid(), 'product_interest',
                    $order['items'][0]['product_id'], null, '/website/menu.html',
                    date('Y-m-d H:i:s', $base - 1100),
                ]);

                if ($customerId !== null && $this->randomFloat() < 0.55) {
                    $stmt->execute([
                        $order['visitor_id'], $customerId, $session, $this->demoUuid(), 'customer_login',
                        null, null, '/website/account.html', date('Y-m-d H:i:s', $base - 800),
                    ]);
                }

                $stmt->execute([
                    $order['visitor_id'], $customerId, $session, $this->demoUuid(), 'add_to_cart',
                    $order['items'][0]['product_id'], null, '/website/cart.html',
                    date('Y-m-d H:i:s', $base - 500),
                ]);

                $stmt->execute([
                    $order['visitor_id'], $customerId, $session, $this->demoUuid(), 'order_completed',
                    null, $order['db_id'], '/website/order-success.html',
                    date('Y-m-d H:i:s', $base),
                ]);
            }

            $cursor = $this->from->setTime(0, 0, 0);
            $days = (int)$this->from->diff($this->to)->days + 1;
            for ($day = 0; $day < $days; $day++) {
                $date = $cursor;
                $dayKey = $date->format('Y-m-d');
                $dayOrders = (int)($this->daily[$dayKey]['orders'] ?? 0);
                $browsers = max(6, (int)round($dayOrders * 1.4 + mt_rand(-3, 4)));
                for ($i = 0; $i < $browsers; $i++) {
                    if ($this->browserPool && $this->randomFloat() < 0.35) {
                        $visitor = $this->browserPool[array_rand($this->browserPool)];
                    } else {
                        $visitor = $this->demoUuid();
                        $this->browserPool[] = $visitor;
                    }
                    $session = 'demo-sess-' . sprintf('%016X', mt_rand(0, 0x7FFFFFFF));
                    $base = $date->setTime(mt_rand(8, 20), mt_rand(0, 59), mt_rand(0, 59))->getTimestamp();
                    $landing = $this->randomFloat() < 0.55 ? '/website/index.html' : '/website/menu.html';
                    $stmt->execute([
                        $visitor, null, $session, $this->demoUuid(), 'website_visit',
                        null, null, $landing, date('Y-m-d H:i:s', $base),
                    ]);

                    $views = mt_rand(1, 3);
                    $usedProducts = [];
                    for ($view = 0; $view < $views; $view++) {
                        $product = $this->products[array_rand($this->products)];
                        if (isset($usedProducts[$product['id']])) {
                            continue;
                        }
                        $usedProducts[$product['id']] = true;
                        $stmt->execute([
                            $visitor, null, $session, $this->demoUuid(), 'product_view',
                            $product['id'], null, '/website/menu.html',
                            date('Y-m-d H:i:s', $base + mt_rand(30, 300) + $view * 20),
                        ]);
                    }

                    if ($this->randomFloat() < 0.50) {
                        $product = $this->products[array_rand($this->products)];
                        $stmt->execute([
                            $visitor, null, $session, $this->demoUuid(), 'product_interest',
                            $product['id'], null, '/website/menu.html',
                            date('Y-m-d H:i:s', $base + mt_rand(360, 600)),
                        ]);
                    }

                    if ($this->randomFloat() < 0.24) {
                        $product = $this->products[array_rand($this->products)];
                        $stmt->execute([
                            $visitor, null, $session, $this->demoUuid(), 'add_to_cart',
                            $product['id'], null, '/website/cart.html',
                            date('Y-m-d H:i:s', $base + mt_rand(660, 900)),
                        ]);
                    }
                }
                $cursor = $cursor->modify('+1 day');
            }

            $this->pdo->commit();
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $error;
        }
    }

    private function cleanDemoData(): void
    {
        $this->pdo->beginTransaction();
        try {
            try {
                $this->pdo->exec("DELETE FROM website_analytics_events WHERE visitor_id LIKE 'deadbeef-%'");
            } catch (PDOException) {
                // Analytics table may not exist yet.
            }
            $this->pdo->exec("DELETE FROM orders WHERE idempotency_key LIKE 'DEMO-YEAR-%'");
            $this->pdo->exec("DELETE FROM expenses WHERE description LIKE '[DEMO]%'");
            $this->pdo->exec("DELETE FROM users WHERE role='customer' AND JSON_UNQUOTE(JSON_EXTRACT(preferences_json, '$.demo')) = 'true'");
            $this->pdo->commit();
        } catch (Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $error;
        }
    }

    private function writeCsv(): void
    {
        if (!is_dir($this->csvDir) && !mkdir($this->csvDir, 0775, true) && !is_dir($this->csvDir)) {
            throw new RuntimeException('Unable to create CSV directory: ' . $this->csvDir);
        }

        $dailyPath = $this->csvDir . DIRECTORY_SEPARATOR . 'demo_year_daily_sales.csv';
        $dailyHandle = fopen($dailyPath, 'wb');
        if ($dailyHandle === false) {
            throw new RuntimeException('Unable to write ' . $dailyPath);
        }
        fwrite($dailyHandle, "\xEF\xBB\xBF");
        fputcsv($dailyHandle, ['date', 'month', 'season', 'peak_month', 'orders', 'completed_orders', 'cancelled_orders', 'items_sold', 'subtotal', 'tax', 'delivery_fees', 'revenue', 'average_order_value']);
        foreach ($this->daily as $row) {
            $aov = $row['completed_orders'] > 0 ? round($row['revenue'] / $row['completed_orders'], 2) : 0;
            fputcsv($dailyHandle, [
                $row['date'], $row['month'], $row['season'], $row['peak'], $row['orders'],
                $row['completed_orders'], $row['cancelled_orders'], $row['items'],
                number_format($row['subtotal'], 2, '.', ''), number_format($row['tax'], 2, '.', ''),
                number_format($row['delivery'], 2, '.', ''), number_format($row['revenue'], 2, '.', ''),
                number_format($aov, 2, '.', ''),
            ]);
        }
        fclose($dailyHandle);

        $monthlyPath = $this->csvDir . DIRECTORY_SEPARATOR . 'demo_year_monthly_summary.csv';
        $monthlyHandle = fopen($monthlyPath, 'wb');
        if ($monthlyHandle === false) {
            throw new RuntimeException('Unable to write ' . $monthlyPath);
        }
        fwrite($monthlyHandle, "\xEF\xBB\xBF");
        fputcsv($monthlyHandle, ['month', 'label', 'season', 'peak_month', 'orders', 'completed_orders', 'cancelled_orders', 'items_sold', 'revenue', 'average_order_value', 'expenses', 'net_profit']);
        foreach ($this->monthly as $row) {
            $aov = $row['completed_orders'] > 0 ? round($row['revenue'] / $row['completed_orders'], 2) : 0;
            $expenses = round((float)$row['expenses'], 2);
            fputcsv($monthlyHandle, [
                $row['month'], $row['label'], $row['season'], $row['peak'], $row['orders'],
                $row['completed_orders'], $row['cancelled_orders'], $row['items'],
                number_format($row['revenue'], 2, '.', ''), number_format($aov, 2, '.', ''),
                number_format($expenses, 2, '.', ''), number_format($row['revenue'] - $expenses, 2, '.', ''),
            ]);
        }
        fclose($monthlyHandle);

        $ordersPath = $this->csvDir . DIRECTORY_SEPARATOR . 'demo_year_orders.csv';
        $ordersHandle = fopen($ordersPath, 'wb');
        if ($ordersHandle === false) {
            throw new RuntimeException('Unable to write ' . $ordersPath);
        }
        fwrite($ordersHandle, "\xEF\xBB\xBF");
        fputcsv($ordersHandle, ['order_number', 'created_at', 'channel', 'customer', 'items', 'item_count', 'subtotal', 'tax', 'delivery_fee', 'total', 'payment_method', 'payment_status', 'order_status', 'fulfillment']);
        foreach ($this->orders as $order) {
            $itemText = [];
            foreach ($order['items'] as $item) {
                $itemText[] = $item['product_name'] . ' x' . $item['quantity'];
            }
            fputcsv($ordersHandle, [
                $order['order_number'], $order['created_at'], $order['channel'], $order['customer_name'],
                implode('; ', $itemText), $order['item_count'],
                number_format($order['subtotal'], 2, '.', ''), number_format($order['tax_amount'], 2, '.', ''),
                number_format($order['delivery_fee'], 2, '.', ''), number_format($order['total_amount'], 2, '.', ''),
                $order['payment']['payment_method'], $order['payment']['payment_status'],
                $order['order_status'], $order['fulfillment'],
            ]);
        }
        fclose($ordersHandle);
    }

    private function summary(): array
    {
        $recognized = array_values(array_filter($this->orders, static fn(array $o): bool => $o['recognized']));
        $cancelled = count($this->orders) - count($recognized);
        $revenue = array_sum(array_column($recognized, 'total_amount'));
        $orders = count($recognized);
        $aov = $orders > 0 ? $revenue / $orders : 0;
        $totals = array_column($recognized, 'total_amount');
        sort($totals);
        $lowest = $totals[0] ?? 0;
        $highest = $totals[count($totals) - 1] ?? 0;

        $dailyRevenue = array_map(static fn(array $d): float => (float)$d['revenue'], $this->daily);
        $weeklyRevenue = array_map(static fn(array $w): float => (float)$w['revenue'], $this->weekly);
        $monthlyRevenue = array_map(static fn(array $m): float => (float)$m['revenue'], $this->monthly);

        $seasonTotals = ['Dry' => 0.0, 'Rainy' => 0.0];
        $seasonOrders = ['Dry' => 0, 'Rainy' => 0];
        foreach ($this->monthly as $month) {
            $seasonTotals[$month['season']] += (float)$month['revenue'];
            $seasonOrders[$month['season']] += (int)$month['completed_orders'];
        }

        $paymentMix = [];
        foreach ($recognized as $order) {
            $method = $order['payment']['payment_method'];
            $paymentMix[$method]['orders'] = ($paymentMix[$method]['orders'] ?? 0) + 1;
            $paymentMix[$method]['revenue'] = ($paymentMix[$method]['revenue'] ?? 0) + $order['total_amount'];
        }

        $productMix = [];
        foreach ($recognized as $order) {
            foreach ($order['items'] as $item) {
                $key = $item['product_name'];
                $productMix[$key]['quantity'] = ($productMix[$key]['quantity'] ?? 0) + $item['quantity'];
                $productMix[$key]['revenue'] = ($productMix[$key]['revenue'] ?? 0) + $item['subtotal'];
            }
        }
        uasort($productMix, static fn(array $a, array $b): int => $b['quantity'] <=> $a['quantity']);
        $productMix = array_slice($productMix, 0, 10, true);

        $expenseTotal = array_sum(array_column($this->expenses, 'amount'));

        return [
            'range' => [$this->from->format('Y-m-d'), $this->to->format('Y-m-d')],
            'days' => (int)$this->from->diff($this->to)->days + 1,
            'orders_total' => count($this->orders),
            'orders_recognized' => $orders,
            'orders_cancelled' => $cancelled,
            'items_sold' => array_sum(array_column($recognized, 'item_count')),
            'revenue' => round($revenue, 2),
            'aov' => round($aov, 2),
            'lowest' => round((float)$lowest, 2),
            'highest' => round((float)$highest, 2),
            'daily' => [
                'avg' => round(array_sum($dailyRevenue) / max(1, count($dailyRevenue)), 2),
                'min' => round(min($dailyRevenue ?: [0]), 2),
                'max' => round(max($dailyRevenue ?: [0]), 2),
            ],
            'weekly' => [
                'avg' => round(array_sum($weeklyRevenue) / max(1, count($weeklyRevenue)), 2),
                'min' => round(min($weeklyRevenue ?: [0]), 2),
                'max' => round(max($weeklyRevenue ?: [0]), 2),
            ],
            'monthly' => [
                'avg' => round(array_sum($monthlyRevenue) / max(1, count($monthlyRevenue)), 2),
                'min' => round(min($monthlyRevenue ?: [0]), 2),
                'max' => round(max($monthlyRevenue ?: [0]), 2),
            ],
            'season' => [
                'Dry' => ['revenue' => round($seasonTotals['Dry'], 2), 'orders' => $seasonOrders['Dry']],
                'Rainy' => ['revenue' => round($seasonTotals['Rainy'], 2), 'orders' => $seasonOrders['Rainy']],
            ],
            'expenses' => round($expenseTotal, 2),
            'net_profit' => round($revenue - $expenseTotal, 2),
            'customers_created' => count($this->customers),
            'expenses_created' => count($this->expenses),
            'payment_mix' => $paymentMix,
            'top_products' => $productMix,
            'monthly_rows' => $this->monthly,
        ];
    }

    private function randomDate(string $start, string $end, int $minHour, int $maxHour): DateTimeImmutable
    {
        $startDate = new DateTimeImmutable($start . ' 00:00:00');
        $endDate = new DateTimeImmutable($end . ' 00:00:00');
        $days = (int)$startDate->diff($endDate)->days;
        $date = $startDate->modify('+' . mt_rand(0, max(0, $days)) . ' days');
        return $date->setTime(mt_rand($minHour, $maxHour), mt_rand(0, 59), mt_rand(0, 59));
    }

    private function demoEmail(string $name, int $index): string
    {
        $slug = strtolower(trim((string)preg_replace('/[^a-z0-9]+/i', '.', $name), '.'));
        return $slug . '.' . ($index + 1) . '@gmail.com';
    }

    private function demoPhone(): string
    {
        return '09' . sprintf('%09d', mt_rand(0, 999999999));
    }

    private function demoUuid(): string
    {
        return sprintf(
            '%s%04x-4%03x-%04x-%012x',
            self::ANALYTICS_VISITOR_PREFIX,
            mt_rand(0, 0xFFFF),
            mt_rand(0, 0xFFF),
            mt_rand(0x8000, 0xBFFF),
            mt_rand(0, 0xFFFFFF) * 0x1000000 + mt_rand(0, 0xFFFFFF)
        );
    }

    private function randomFloat(): float
    {
        return mt_rand() / mt_getrandmax();
    }

    private function gauss(): float
    {
        if ($this->gaussSpare !== null) {
            $value = $this->gaussSpare;
            $this->gaussSpare = null;
            return $value;
        }
        do {
            $u1 = $this->randomFloat();
        } while ($u1 <= 1.0e-9);
        $u2 = $this->randomFloat();
        $magnitude = sqrt(-2.0 * log($u1));
        $this->gaussSpare = $magnitude * sin(2.0 * M_PI * $u2);
        return $magnitude * cos(2.0 * M_PI * $u2);
    }

    private function pickIndex(array $weights): int
    {
        $total = array_sum($weights);
        $target = $this->randomFloat() * $total;
        $accumulated = 0.0;
        foreach ($weights as $index => $weight) {
            $accumulated += (float)$weight;
            if ($target <= $accumulated) {
                return (int)$index;
            }
        }
        return (int)array_key_last($weights);
    }

    private function pickKey(array $weights): int|string
    {
        $total = array_sum($weights);
        $target = $this->randomFloat() * $total;
        $accumulated = 0.0;
        foreach ($weights as $key => $weight) {
            $accumulated += (float)$weight;
            if ($target <= $accumulated) {
                return $key;
            }
        }
        return array_key_first($weights);
    }
}

function demo_usage(): void
{
    fwrite(STDOUT, <<<TXT
Trippers Coffee one-year demo data seeder

Usage:
  php backend/scripts/seed_demo_year.php --dry-run
  php backend/scripts/seed_demo_year.php --clean
  php backend/scripts/seed_demo_year.php --clean --with-analytics

Options:
  --from=YYYY-MM-DD   First day (default 2025-12-01)
  --to=YYYY-MM-DD     Last day (default 2026-11-28)
  --base-orders=N     Average orders on a normal day (default 18.5)
  --seed=N            Deterministic random seed (default 20261129)
  --dry-run           Generate and print the summary without writing
  --clean             Remove previously generated demo rows first
  --no-expenses       Skip demo expense records
  --with-analytics    Also create website funnel events
  --csv-dir=PATH      CSV output directory (default database/seeds)
  --help              Show this help

TXT);
}

function demo_money(float $value): string
{
    return 'PHP ' . number_format($value, 2);
}

function demo_print_summary(array $summary, array $options): void
{
    fwrite(STDOUT, "\nTrippers Coffee demo year seed\n");
    fwrite(STDOUT, str_repeat('=', 54) . "\n");
    fwrite(STDOUT, sprintf("Range          : %s to %s (%d days)\n", $summary['range'][0], $summary['range'][1], $summary['days']));
    fwrite(STDOUT, sprintf("Seed           : %d (base %.1f orders/day)\n", (int)$options['seed'], (float)$options['base_orders']));
    fwrite(STDOUT, sprintf("Orders         : %s (%s completed, %s cancelled)\n", number_format($summary['orders_total']), number_format($summary['orders_recognized']), number_format($summary['orders_cancelled'])));
    fwrite(STDOUT, sprintf("Items sold     : %s\n", number_format($summary['items_sold'])));
    fwrite(STDOUT, sprintf("Revenue        : %s\n", demo_money((float)$summary['revenue'])));
    fwrite(STDOUT, sprintf("Average order  : %s\n", demo_money((float)$summary['aov'])));
    fwrite(STDOUT, sprintf("Highest order  : %s\n", demo_money((float)$summary['highest'])));
    fwrite(STDOUT, sprintf("Lowest order   : %s\n", demo_money((float)$summary['lowest'])));
    fwrite(STDOUT, sprintf("Daily revenue  : avg %s | low %s | high %s\n", demo_money((float)$summary['daily']['avg']), demo_money((float)$summary['daily']['min']), demo_money((float)$summary['daily']['max'])));
    fwrite(STDOUT, sprintf("Weekly revenue : avg %s | low %s | high %s\n", demo_money((float)$summary['weekly']['avg']), demo_money((float)$summary['weekly']['min']), demo_money((float)$summary['weekly']['max'])));
    fwrite(STDOUT, sprintf("Monthly revenue: avg %s | low %s | high %s\n", demo_money((float)$summary['monthly']['avg']), demo_money((float)$summary['monthly']['min']), demo_money((float)$summary['monthly']['max'])));
    fwrite(STDOUT, sprintf("Dry season     : %s (%s orders)\n", demo_money((float)$summary['season']['Dry']['revenue']), number_format((int)$summary['season']['Dry']['orders'])));
    fwrite(STDOUT, sprintf("Rainy season   : %s (%s orders)\n", demo_money((float)$summary['season']['Rainy']['revenue']), number_format((int)$summary['season']['Rainy']['orders'])));
    if ((float)$summary['expenses'] > 0) {
        fwrite(STDOUT, sprintf("Expenses       : %s\n", demo_money((float)$summary['expenses'])));
        fwrite(STDOUT, sprintf("Net profit     : %s\n", demo_money((float)$summary['net_profit'])));
    }
    fwrite(STDOUT, "\nMonthly breakdown\n");
    fwrite(STDOUT, str_repeat('-', 88) . "\n");
    fwrite(STDOUT, sprintf("%-9s %-7s %-6s %8s %12s %12s %12s\n", 'Month', 'Season', 'Peak', 'Orders', 'Revenue', 'Expenses', 'Net'));
    foreach ($summary['monthly_rows'] as $row) {
        fwrite(STDOUT, sprintf(
            "%-9s %-7s %-6s %8s %12s %12s %12s\n",
            $row['label'],
            $row['season'],
            $row['peak'] ? 'Yes' : 'No',
            number_format((int)$row['completed_orders']),
            number_format((float)$row['revenue'], 2),
            number_format((float)$row['expenses'], 2),
            number_format((float)$row['revenue'] - (float)$row['expenses'], 2)
        ));
    }
    fwrite(STDOUT, "\nPayment mix\n");
    fwrite(STDOUT, str_repeat('-', 54) . "\n");
    foreach ($summary['payment_mix'] as $method => $row) {
        fwrite(STDOUT, sprintf("%-12s %8s orders %14s\n", $method, number_format((int)$row['orders']), demo_money((float)$row['revenue'])));
    }
    fwrite(STDOUT, "\nTop products\n");
    fwrite(STDOUT, str_repeat('-', 54) . "\n");
    foreach ($summary['top_products'] as $name => $row) {
        fwrite(STDOUT, sprintf("%-28s %8s pcs %14s\n", $name, number_format((int)$row['quantity']), demo_money((float)$row['revenue'])));
    }
}

$options = getopt('', [
    'from::', 'to::', 'base-orders::', 'seed::', 'dry-run', 'clean',
    'no-expenses', 'with-analytics', 'csv-dir::', 'help',
]);

if (isset($options['help'])) {
    demo_usage();
    exit(0);
}

$root = dirname(__DIR__, 2);
$envFile = $root . '/backend/config/env.php';
if (is_file($envFile)) {
    require $envFile;
}
$config = require $root . '/backend/config/database.php';
$dsn = sprintf(
    'mysql:host=%s;port=%d;dbname=%s;charset=%s',
    $config['host'],
    $config['port'],
    $config['name'],
    $config['charset']
);

try {
    $pdo = new PDO($dsn, $config['user'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec("SET time_zone = '+08:00'");
} catch (PDOException $error) {
    fwrite(STDERR, 'Database connection failed: ' . $error->getMessage() . "\n");
    exit(1);
}

$seederOptions = [
    'from' => (string)($options['from'] ?? '2025-12-01'),
    'to' => (string)($options['to'] ?? '2026-11-28'),
    'base_orders' => (float)($options['base-orders'] ?? 18.5),
    'seed' => (int)($options['seed'] ?? 20261129),
    'with_expenses' => !isset($options['no-expenses']),
    'with_analytics' => isset($options['with-analytics']),
    'csv_dir' => (string)($options['csv-dir'] ?? ($root . '/database/seeds')),
];

$dryRun = isset($options['dry-run']);
$clean = isset($options['clean']);

try {
    $seeder = new DemoYearSeeder($pdo, $seederOptions);
    $summary = $seeder->run($dryRun, $clean);
    demo_print_summary($summary, $seederOptions);

    if ($dryRun) {
        fwrite(STDOUT, "\nDry run only. No rows were written.\n");
    } else {
        fwrite(STDOUT, sprintf(
            "\nInserted %s orders, %s demo customers, and %s demo expenses.\n",
            number_format($summary['orders_total']),
            number_format($summary['customers_created']),
            number_format($summary['expenses_created'])
        ));
        fwrite(STDOUT, "CSV files written to: " . $seederOptions['csv_dir'] . "\n");
    }
} catch (Throwable $error) {
    fwrite(STDERR, 'Seed failed: ' . $error->getMessage() . "\n");
    exit(1);
}
