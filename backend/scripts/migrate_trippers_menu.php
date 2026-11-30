<?php
declare(strict_types=1);

/**
 * CLI helper: seed the six current menu categories, products, and sizes.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../includes/bootstrap.php';
$pdo = db();

$categories = [
    'COFFEE' => ['coffee', 'Coffee drinks', 1],
    'NON-COFFEE – ICED' => ['non-coffee-iced', 'Iced non-coffee drinks', 2],
    'PREMIUM NON-COFFEE' => ['premium-non-coffee', 'Premium non-coffee drinks', 3],
    'FRAPPE' => ['frappe', 'Blended drinks', 4],
    'UBE SERIES' => ['ube-series', 'Ube drinks', 5],
    'MATCHA SERIES' => ['matcha-series', 'Matcha drinks', 6],
];
$categoryImages = [
    'COFFEE' => 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=84',
    'NON-COFFEE – ICED' => 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=84',
    'PREMIUM NON-COFFEE' => 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=900&q=84',
    'FRAPPE' => 'https://images.unsplash.com/photo-1572442388796-11668a67e53d?auto=format&fit=crop&w=900&q=84',
    'UBE SERIES' => 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=900&q=84',
    'MATCHA SERIES' => 'https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&w=900&q=84',
];

$menu = [
    ['cafe-latte', 'Cafe Latte', 'COFFEE', 49, '16oz', '☕'],
    ['americano', 'Americano', 'COFFEE', 49, '16oz', '☕'],
    ['vietnamese', 'Vietnamese', 'COFFEE', 59, '16oz', '☕'],
    ['spanish-latte', 'Spanish Latte', 'COFFEE', 59, '16oz', '☕'],
    ['mocha-latte', 'Mocha Latte', 'COFFEE', 59, '16oz', '☕'],
    ['white-mocha', 'White Mocha', 'COFFEE', 59, '16oz', '☕'],
    ['caramel-latte', 'Caramel Latte', 'COFFEE', 59, '16oz', '☕'],
    ['hazelnut', 'Hazelnut', 'COFFEE', 59, '16oz', '☕'],
    ['caramel-hazelnut', 'Caramel Hazelnut', 'COFFEE', 59, '16oz', '☕'],
    ['caramel-macchiato', 'Caramel Macchiato', 'COFFEE', 69, '16oz', '☕'],
    ['caramel-mocha', 'Caramel Mocha', 'COFFEE', 69, '16oz', '☕'],
    ['salted-caramel', 'Salted Caramel', 'COFFEE', 69, '16oz', '☕'],
    ['french-vanilla', 'French Vanilla', 'COFFEE', 69, '16oz', '☕'],

    ['iced-choco', 'Iced Choco', 'NON-COFFEE – ICED', 49, '16oz', '🍫'],
    ['strawberry-latte', 'Strawberry Latte', 'NON-COFFEE – ICED', 49, '16oz', '🍓'],
    ['strawberry-oreo', 'Strawberry Oreo', 'NON-COFFEE – ICED', 59, '16oz', '🍓'],
    ['cookies-and-cream', 'Cookies and Cream', 'NON-COFFEE – ICED', 59, '16oz', '🍪'],
    ['choco-hazelnut', 'Choco Hazelnut', 'NON-COFFEE – ICED', 59, '16oz', '🍫'],
    ['fruit-soda', 'Fruit Soda', 'NON-COFFEE – ICED', 49, '16oz', '🥤'],
    ['vanilla-strawberry', 'Vanilla Strawberry', 'NON-COFFEE – ICED', 59, '16oz', '🍓'],
    ['white-cookie', 'White Cookie', 'NON-COFFEE – ICED', 69, '16oz', '🍪'],

    ['biscoff-latte', 'Biscoff Latte', 'PREMIUM NON-COFFEE', 79, '16oz', '☕'],
    ['nutella-latte', 'Nutella Latte', 'PREMIUM NON-COFFEE', 79, '16oz', '🍫'],

    ['strawberry-frappe', 'Strawberry', 'FRAPPE', 89, '22oz', '🍓'],
    ['oreo-matcha-frappe', 'Oreo Matcha', 'FRAPPE', 89, '22oz', '🍵'],
    ['cookies-and-cream-frappe', 'Cookies and Cream', 'FRAPPE', 89, '22oz', '🍪'],
    ['ube-frappe', 'Ube', 'FRAPPE', 89, '22oz', '🟣'],
    ['caramel-frappe', 'Caramel', 'FRAPPE', 89, '22oz', '☕'],
    ['chocolate-frappe', 'Chocolate', 'FRAPPE', 89, '22oz', '🍫'],

    ['ube-latte', 'Ube Latte', 'UBE SERIES', 59, '16oz', '🟣'],
    ['ube-oreo', 'Ube Oreo', 'UBE SERIES', 69, '16oz', '🟣'],
    ['cafe-ube', 'Cafe Ube', 'UBE SERIES', 69, '16oz', '🟣'],
    ['ube-matcha', 'Ube Matcha', 'UBE SERIES', 69, '16oz', '🍵'],

    ['matcha-latte', 'Matcha Latte', 'MATCHA SERIES', 59, '16oz', '🍵'],
    ['oreo-matcha', 'Oreo Matcha', 'MATCHA SERIES', 59, '16oz', '🍵'],
    ['dirty-matcha', 'Dirty Matcha', 'MATCHA SERIES', 59, '16oz', '🍵'],
    ['matcha-strawberry', 'Matcha Strawberry', 'MATCHA SERIES', 59, '16oz', '🍵'],
];
$legacyStarterCodes = [
    'iced-caramel-latte', 'cold-brew', 'iced-shaken-espresso', 'java-chip-frappe',
    'cookies-cream-frappe', 'earl-grey', 'croissant', 'blueberry-muffin',
    'turkey-sandwich', 'eggs-toast',
];

try {
    $hasSize = $pdo->query("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='products' AND column_name='size'")->fetchColumn();
    if (!(int)$hasSize) $pdo->exec('ALTER TABLE products ADD COLUMN size VARCHAR(40) NULL AFTER name');

    $pdo->beginTransaction();

    // Retain the existing category rows for references, but publish only the six menu categories.
    $pdo->exec('UPDATE categories SET is_active=0');
    $categoryIds = [];
    $findCategory = $pdo->prepare('SELECT id FROM categories WHERE name=? OR slug=? ORDER BY (name=?) DESC LIMIT 1');
    $insertCategory = $pdo->prepare('INSERT INTO categories(name,slug,description,is_active,sort_order) VALUES(?,?,?,?,?)');
    $updateCategory = $pdo->prepare('UPDATE categories SET name=?,slug=?,description=?,is_active=1,sort_order=? WHERE id=?');
    foreach ($categories as $name => [$slug, $description, $order]) {
        $findCategory->execute([$name, $slug, $name]);
        $id = (int)$findCategory->fetchColumn();
        if ($id) {
            $updateCategory->execute([$name, $slug, $description, $order, $id]);
        } else {
            $insertCategory->execute([$name, $slug, $description, 1, $order]);
            $id = (int)$pdo->lastInsertId();
        }
        $categoryIds[$name] = $id;
    }

    // Retire only products from the old bundled starter menu. Historical references remain valid.
    $legacyPlaceholders = implode(',', array_fill(0, count($legacyStarterCodes), '?'));
    $pdo->prepare("UPDATE products SET product_status='archived',availability=0 WHERE product_code IN ($legacyPlaceholders)")->execute($legacyStarterCodes);
    // Retired Combo Meals products stay archived under FRAPPE; the category is gone.

    $upsert = $pdo->prepare(
        "INSERT INTO products (category_id,product_code,name,size,description,price,cost,image_path,availability,product_status,featured,best_seller,badge,emoji,included_items,options_json)
         VALUES (?,?,?,?,?,?,0,?,1,'active',0,0,NULL,?,'[]','[]')
         ON DUPLICATE KEY UPDATE category_id=VALUES(category_id),name=VALUES(name),size=VALUES(size),description=VALUES(description),price=VALUES(price),image_path=IF(image_path='',VALUES(image_path),image_path),availability=1,product_status='active',emoji=VALUES(emoji),included_items='[]',options_json='[]'"
    );
    foreach ($menu as [$code, $name, $category, $price, $size, $emoji]) {
        $categoryId = $categoryIds[$category];
        $upsert->execute([$categoryId, $code, $name, $size, $size . ' freshly prepared', $price, $categoryImages[$category], $emoji]);
        // Stock lives on products now; new rows start at stock_quantity = 0.
    }

    $pdo->commit();
    echo 'Menu migration complete: ' . count($menu) . ' menu products across ' . count($categories) . ' active categories.' . PHP_EOL;
    echo 'Existing matching stock was preserved; new products start at zero stock for Admin to count.' . PHP_EOL;
} catch (Throwable $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    fwrite(STDERR, 'Menu migration failed: ' . $error->getMessage() . PHP_EOL);
    exit(1);
}
