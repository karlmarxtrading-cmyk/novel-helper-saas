<?php

use App\Billing\PaymentService;
use App\Models\AuditLog;
use App\Models\Order;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Str;

require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! $app->environment('local') || config('database.default') !== 'sqlite'
    || realpath(config('database.connections.sqlite.database')) !== realpath(storage_path('e2e/e2e.sqlite'))
    || config('novel_helper.payment_profile') !== 'SYNTHETIC_TEST') {
    throw new RuntimeException('Browser fixture requires the isolated local E2E database.');
}
if ($argv[1] === 'inspect') {
    $order = Order::where('public_id', $argv[2])->firstOrFail();
    echo json_encode([
        'state' => $order->status, 'mode' => $order->approval_mode, 'grants' => $order->grant()->count(),
        'settlements' => $order->settlement()->count(), 'end' => $order->grant?->ends_at->utc()->format('Y-m-d H:i'),
        'events' => AuditLog::where('action', 'payment.approve')->where('meta->order', $order->public_id)->count(),
    ]);
    return;
}
$role = $argv[1];
if (! in_array($role, ['owner', 'admin'], true)) {
    throw new InvalidArgumentException('Unsupported fixture role');
}
$key = Str::lower(Str::random(12));
$password = Str::random(24);
$staff = User::factory()->withMfa()->create(['name'=>'QA '.ucfirst($role), 'email'=>$role.'.'.$key.'@example.invalid', 'role'=>$role, 'password'=>$password]);
$buyer = User::factory()->create(['name'=>'Penulis Demo', 'email'=>'penulis.'.$key.'@example.invalid', 'password'=>$password]);
$payments = app(PaymentService::class);
$order = $payments->createOrder($buyer, 'test-bank-idr', Str::random(32));
$payments->claim($buyer, $order);
echo json_encode(['staff'=>$staff->email, 'buyer'=>$buyer->email, 'password'=>$password,
    'reference'=>$order->public_id, 'code'=>(new PragmaRX\Google2FA\Google2FA)->getCurrentOtp($staff->mfa_secret)]);
