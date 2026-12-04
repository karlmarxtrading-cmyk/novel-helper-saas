<?php

/*
|--------------------------------------------------------------------------
| Novel Helper SaaS configuration (dynanca_saas v1.1 §8)
|--------------------------------------------------------------------------
| Business values that the Owner has NOT decided yet are deliberately left
| UNSET. While any of them is unset, checkout stays closed. Nothing here
| guesses a Premium duration (none is copied from other products) or enables real money.
*/

$durationDays = env('PREMIUM_DURATION_DAYS');

return [

    'product_name' => env('PRODUCT_NAME', 'Novel Helper'),

    // Opens creation of manual transfer requests. Staff verify settlement separately. Default FALSE. See App\Billing\PaymentConfig::checkoutBlockers().
    'payments_enabled' => (bool) env('PAYMENTS_ENABLED', false),

    // Required (non-empty) before payments may open in production: a reference to the
    // Owner's written business/operational sign-off (decisions D01–D03, D06).
    'payments_owner_approval_ref' => env('PAYMENTS_OWNER_APPROVAL_REF'),

    // DYNANCA_CANON | SYNTHETIC_TEST | NONE
    'payment_profile' => env('PAYMENT_PROFILE', 'NONE'),

    'plan' => [
        'code' => 'novel-helper-premium',
        'name' => env('PREMIUM_PLAN_NAME', 'Novel Helper Premium'),
        // Bump whenever price/duration/terms change; old orders keep their own snapshot.
        'version' => env('PREMIUM_PLAN_VERSION', 'UNSET'),
        // D01 — NOT DECIDED. null keeps checkout closed.
        'duration_days' => is_numeric($durationDays) && (int) $durationDays > 0 ? (int) $durationDays : null,
    ],

    // Version of terms/refund/fee policy shown at checkout (D03). UNSET keeps checkout closed in production.
    'policy_version' => env('PAYMENT_POLICY_VERSION', 'UNSET'),

    'profiles' => [
        // Canon data from REFERENSI/dynanca_saas_v1_1.md §4.1 — copied exactly.
        // Present as configuration; NOT activated (payments_enabled=false) until the Owner approves.
        'DYNANCA_CANON' => [
            'synthetic' => false,
            'methods' => [
                'bca-malvin-gandi' => [
                    'label' => 'BCA — Malvin Gandi',
                    'bank_name' => 'BCA',
                    'account_number' => '8705485387',
                    'recipient_name' => 'Malvin Gandi',
                    'amount_minor' => 200000,
                    'currency' => 'IDR',
                    'currency_scale' => 0,
                ],
                'anz-malvin-gandi' => [
                    'label' => 'ANZ Bank — Malvin Gandi',
                    'bank_name' => 'ANZ Bank',
                    'account_number' => '06-0323-0820265-00',
                    'recipient_name' => 'Malvin Gandi',
                    'amount_minor' => 2000,
                    'currency' => 'NZD',
                    'currency_scale' => 2,
                ],
                'bca-mursofi' => [
                    'label' => 'BCA — Mursofi',
                    'bank_name' => 'BCA',
                    'account_number' => '553-088-7962',
                    'recipient_name' => 'Mursofi',
                    'amount_minor' => 200000,
                    'currency' => 'IDR',
                    'currency_scale' => 0,
                ],
            ],
            'support' => [
                ['name' => 'MURSOFI', 'whatsapp' => '+62 897-8197-222', 'url' => 'https://wa.me/628978197222'],
                ['name' => 'MALVIN', 'whatsapp' => '+64 22 307 9076', 'url' => 'https://wa.me/64223079076'],
            ],
        ],

        // Clearly fake data for automated tests / staging rehearsal. Refused in production.
        'SYNTHETIC_TEST' => [
            'synthetic' => true,
            'methods' => [
                'test-bank-idr' => [
                    'label' => 'TEST BANK IDR — bukan rekening nyata',
                    'bank_name' => 'TEST BANK',
                    'account_number' => '000-TEST-0001',
                    'recipient_name' => 'PENERIMA UJI',
                    'amount_minor' => 1000,
                    'currency' => 'IDR',
                    'currency_scale' => 0,
                ],
                'test-bank-nzd' => [
                    'label' => 'TEST BANK NZD — not a real account',
                    'bank_name' => 'TEST BANK NZ',
                    'account_number' => '00-0000-0000000-00',
                    'recipient_name' => 'TEST RECIPIENT',
                    'amount_minor' => 100,
                    'currency' => 'NZD',
                    'currency_scale' => 2,
                ],
            ],
            'support' => [
                ['name' => 'TEST SUPPORT', 'whatsapp' => '+00 000 000 000', 'url' => 'https://wa.me/0'],
            ],
        ],

        'NONE' => ['synthetic' => false, 'methods' => [], 'support' => []],
    ],

    'studio' => [
        // Private build output. NEVER inside public/. Populated by `php artisan studio:install`.
        'dist_path' => env('STUDIO_DIST_PATH') ?: base_path('studio-dist'),
    ],

    'security' => [
        // Sensitive staff actions need a password + TOTP re-check within this window.
        'reauth_minutes' => (int) env('STAFF_REAUTH_MINUTES', 10),
        'temporary_password_length' => 16,
    ],
];
