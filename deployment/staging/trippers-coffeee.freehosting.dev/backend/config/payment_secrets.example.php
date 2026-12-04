<?php
declare(strict_types=1);

// Copy to payment_secrets.php and fill in real values. Never commit the copy.
// For browser redirects/webhooks, APP_BASE_URL must be a public HTTPS URL.
// Only list payment methods activated on your PayMongo merchant account.
return [
    'secretKey' => '',       // sk_test_... or sk_live_...
    'webhookSecret' => '',   // webhook signing secret from the PayMongo dashboard
    'livemode' => false,     // true only when using sk_live_...
    'paymentMethods' => ['gcash', 'maya', 'card'], // Only methods active on your PayMongo account
];
