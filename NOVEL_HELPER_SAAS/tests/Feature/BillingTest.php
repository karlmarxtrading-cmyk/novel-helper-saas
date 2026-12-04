<?php

namespace Tests\Feature;

use App\Accounts\AccessService;
use App\Accounts\AccountService;
use App\Accounts\ActionDenied;
use App\Billing\PaymentConfig;
use App\Billing\PaymentService;
use App\Models\AccessGrant;
use App\Models\Order;
use App\Models\Settlement;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** S24–S31, S43: manual transfer, settlement-only activation, idempotency, canon data. */
class BillingTest extends TestCase
{
    use RefreshDatabase;

    private function pay(): PaymentService
    {
        return app(PaymentService::class);
    }

    private function settle(Order $o, array $over = []): array
    {
        return $over + ['bank_reference' => 'TRX-'.$o->id, 'amount' => (string) ($o->amount_minor / (10 ** $o->currency_scale)), 'currency' => $o->currency, 'received_at' => now()->subMinute()->toDateTimeString(), 'account_checked' => true];
    }

    public function test_S43_payments_are_disabled_by_default_and_nothing_can_be_ordered(): void
    {
        $this->assertFalse(config('novel_helper.payments_enabled'));
        $this->assertNull(config('novel_helper.plan.duration_days'));
        $this->assertContains('payments_disabled', app(PaymentConfig::class)->checkoutBlockers());
        $this->assertContains('duration_not_decided', app(PaymentConfig::class)->checkoutBlockers());
        $u = User::factory()->create();
        $this->loginAs($u, false, false)->get('/account/upgrade')->assertOk()->assertSee(__('business.closed'))->assertDontSee('name="method"', false);
        $this->post('/orders', ['method' => 'bca-malvin-gandi', 'idempotency_key' => str_repeat('k', 32), 'accept_terms' => 1])->assertSessionHasErrors('action');
        $this->assertSame(0, Order::count());
        // Config file never defaults to a duration (no 370 copied from another product).
        $this->assertStringNotContainsString('370', file_get_contents(config_path('novel_helper.php')));
    }

    public function test_S43_production_locks_even_when_flag_is_true(): void
    {
        $this->enableSyntheticPayments();
        $this->app['env'] = 'production';
        $b = app(PaymentConfig::class)->checkoutBlockers();
        $this->assertContains('synthetic_profile_in_production', $b);
        $this->assertContains('owner_approval_missing', $b);
        $this->assertContains('policy_version_unset', $b);
        $this->app['env'] = 'testing';
    }

    public function test_staging_uses_the_order_switch_and_persists_normal_customer_requests(): void
    {
        $this->enableCanonPaymentsForTest();
        config(['novel_helper.plan.duration_days' => 180, 'novel_helper.payments_enabled' => false]);
        $user = User::factory()->create();
        $this->loginAs($user, false, false);
        $this->app['env'] = 'staging';

        foreach (['id' => ['Rp200.000', '180 hari'], 'en' => ['Rp200,000', '180 days']] as $lang => [$amount, $duration]) {
            foreach (['/pricing', '/account/upgrade'] as $path) {
                $this->get($path.'?lang='.$lang)->assertOk()->assertSee($amount)->assertSee('NZD 20')
                    ->assertSee($duration)->assertDontSee('8705485387')->assertDontSee('553-088-7962')
                    ->assertDontSee('06-0323-0820265-00')->assertDontSee('name="method"', false);
            }
            $this->get('/support?lang='.$lang)->assertOk()->assertSee('href="https://wa.me/628978197222"', false)
                ->assertSee('href="https://wa.me/64223079076"', false)
                ->assertSee($lang === 'en' ? 'Where is my manuscript stored?' : 'Di mana naskah saya disimpan?');
        }

        $csrf = str_repeat('c', 40);
        $request = ['_token' => $csrf, 'method' => 'bca-malvin-gandi', 'idempotency_key' => str_repeat('s', 32), 'accept_terms' => 1, 'return_to' => 'upgrade'];
        $this->withSession(['_token' => $csrf])->post('/orders', $request)->assertSessionHasErrors('action');
        config(['novel_helper.payments_enabled' => true]);
        $this->assertTrue(app(PaymentConfig::class)->checkoutOpen($user));
        $this->post('/orders', $request)->assertRedirect(route('upgrade'));
        $this->post('/orders', $request)->assertRedirect(route('upgrade'));
        $order = Order::sole();
        $this->assertSame('DYNANCA_CANON', $order->payment_profile);
        $this->assertFalse($order->snapshot['synthetic']);
        $this->get('/account/upgrade')->assertOk()->assertSee($order->public_id)->assertSee('wa.me/628978197222?text=')->assertSee('wa.me/64223079076?text=');
        $this->get('/account')->assertOk()->assertSee($order->public_id)->assertSee('Free');
        $this->assertDatabaseCount('settlements', 0);
    }

    public function test_S31_dynanca_canon_data_is_exact_and_strings(): void
    {
        $p = config('novel_helper.profiles.DYNANCA_CANON');
        $this->assertSame([
            'bca-malvin-gandi' => ['BCA', '8705485387', 'Malvin Gandi', 200000, 'IDR', 0],
            'anz-malvin-gandi' => ['ANZ Bank', '06-0323-0820265-00', 'Malvin Gandi', 2000, 'NZD', 2],
            'bca-mursofi' => ['BCA', '553-088-7962', 'Mursofi', 200000, 'IDR', 0],
        ], array_map(fn ($m) => [$m['bank_name'], $m['account_number'], $m['recipient_name'], $m['amount_minor'], $m['currency'], $m['currency_scale']], $p['methods']));
        foreach ($p['methods'] as $m) {
            $this->assertIsString($m['account_number']);
        }
        $this->assertSame([['MURSOFI', '+62 897-8197-222', 'https://wa.me/628978197222'], ['MALVIN', '+64 22 307 9076', 'https://wa.me/64223079076']], array_map(fn ($c) => [$c['name'], $c['whatsapp'], $c['url']], $p['support']));
        $this->assertFalse(config('novel_helper.payments_enabled'));

        // Rendered checkout/status with the canon profile selected (synthetic duration fixture).
        $this->enableCanonPaymentsForTest();
        $u = User::factory()->create();
        $this->loginAs($u, false, false)->get('/account/upgrade')->assertSee('BCA — Malvin Gandi')->assertSee('BCA — Mursofi')->assertSee('ANZ Bank — Malvin Gandi')->assertSee('Rp200.000 IDR')->assertSee('NZD 20')->assertSee('https://wa.me/628978197222')->assertSee('https://wa.me/64223079076');
        $o = $this->pay()->createOrder($u, 'anz-malvin-gandi', str_repeat('n', 32));
        $this->get(route('orders.show', $o))->assertSee('06-0323-0820265-00')->assertSee('Malvin Gandi')->assertSee('NZD 20')->assertSee($o->public_id)->assertSee('Salin nomor rekening')->assertSee('+64 22 307 9076')->assertSee('+62 897-8197-222');
        $this->get('/support')->assertSee('+62 897-8197-222')->assertSee('+64 22 307 9076');
        $this->assertSame('06-0323-0820265-00', Order::first()->account_number);
        $this->assertSame(2000, Order::first()->amount_minor);
    }

    public function test_S24_order_snapshot_is_frozen_before_transfer(): void
    {
        $this->enableSyntheticPayments(30);
        $u = User::factory()->create();
        $this->loginAs($u, false, false);
        $key = str_repeat('s', 32);
        $this->post('/orders', ['method' => 'test-bank-nzd', 'idempotency_key' => $key, 'accept_terms' => 1])->assertRedirect();
        $o = Order::sole();
        $this->assertSame([Order::AWAITING, 'test-1', 30, 'TEST BANK NZ', '00-0000-0000000-00', 'TEST RECIPIENT', 100, 'NZD', 2], [$o->status, $o->plan_version, $o->duration_days, $o->bank_name, $o->account_number, $o->recipient_name, $o->amount_minor, $o->currency, $o->currency_scale]);
        // Re-configuring prices/duration/accounts later does not change the order.
        config(['novel_helper.profiles.SYNTHETIC_TEST.methods.test-bank-nzd.amount_minor' => 99999, 'novel_helper.plan.duration_days' => 99, 'novel_helper.profiles.SYNTHETIC_TEST.methods.test-bank-nzd.account_number' => 'CHANGED']);
        $o->refresh();
        $this->assertSame([100, 30, '00-0000-0000000-00'], [$o->amount_minor, $o->duration_days, $o->account_number]);
        // Replaying the same submit returns the same order; a new submit while one is open returns it too.
        $this->post('/orders', ['method' => 'test-bank-nzd', 'idempotency_key' => $key, 'accept_terms' => 1]);
        $this->post('/orders', ['method' => 'test-bank-idr', 'idempotency_key' => str_repeat('t', 32), 'accept_terms' => 1]);
        $this->assertSame(1, Order::count());
        // Browser cannot choose the amount.
        $this->post('/orders', ['method' => 'test-bank-nzd', 'idempotency_key' => str_repeat('u', 32), 'accept_terms' => 1, 'amount_minor' => 1]);
        $this->assertSame(100, Order::sole()->amount_minor);
    }

    public function test_orders_require_verified_email_and_are_private_to_owner(): void
    {
        $this->enableSyntheticPayments();
        $unverified = User::factory()->unverified()->create();
        $this->loginAs($unverified, false, false)->post('/orders', ['method' => 'test-bank-idr', 'idempotency_key' => str_repeat('v', 32), 'accept_terms' => 1])->assertRedirect(route('verification.notice'));
        $a = User::factory()->create();
        $b = User::factory()->create();
        $o = $this->pay()->createOrder($a, 'test-bank-idr', str_repeat('w', 32));
        $this->loginAs($b, false, false)->get(route('orders.show', $o))->assertNotFound();
        $this->post(route('orders.claim', $o))->assertNotFound();
        $this->post(route('orders.cancel', $o))->assertNotFound();
        $this->assertSame(Order::AWAITING, $o->fresh()->status);
    }

    public function test_S25_i_have_paid_only_marks_pending(): void
    {
        $this->enableSyntheticPayments();
        $u = User::factory()->create();
        $o = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('x', 32));
        $this->loginAs($u, false, false)->post(route('orders.claim', $o))->assertSessionHas('status', fn ($s) => str_contains($s, 'Premium BELUM aktif'));
        $this->assertSame(Order::PENDING, $o->fresh()->status);
        $this->assertSame(0, AccessGrant::count());
        $this->assertSame('free', app(AccessService::class)->effectiveTier($u));
        $this->get(route('orders.show', $o))->assertSee('Menunggu verifikasi dana');
    }

    public function test_S26_approval_without_verified_settlement_is_refused(): void
    {
        $this->enableSyntheticPayments();
        $admin = User::factory()->admin()->withMfa()->create();
        $u = User::factory()->create();
        $o = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('y', 32));
        $this->pay()->claim($u, $o);
        $this->loginAs($admin);
        // No bank reference, no "account checked", screenshot-only note: all refused.
        $this->post(route('admin.payments.approve', $o), ['amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->toDateTimeString(), 'note' => 'screenshot WhatsApp terlampir'])->assertSessionHasErrors(['bank_reference', 'account_checked']);
        $this->post(route('admin.payments.approve', $o), ['bank_reference' => 'TRX-OK', 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->toDateTimeString()])->assertSessionHasErrors('account_checked');
        $this->assertSame(0, AccessGrant::count());
        $this->assertSame(0, Settlement::count());
        $this->assertSame(Order::PENDING, $o->fresh()->status);
        // A customer cannot approve themselves.
        auth()->logout();
        $this->loginAs($u)->post(route('admin.payments.approve', $o), ['bank_reference' => 'X', 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->toDateTimeString(), 'account_checked' => 1])->assertForbidden();
    }

    public function test_S27_approve_once_atomic_utc_and_replay_is_idempotent(): void
    {
        $this->enableSyntheticPayments(180);
        $this->travelTo(now()->utc()->setTime(10, 0));
        $admin = User::factory()->admin()->withMfa()->create();
        $u = User::factory()->create();
        $o = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('z', 32));
        $this->pay()->claim($u, $o);
        $this->loginAs($admin)->post(route('admin.payments.approve', $o), ['bank_reference' => 'BCA-20261203-001', 'amount' => '1000', 'currency' => 'idr', 'received_at' => now()->subHour()->toDateTimeString(), 'account_checked' => 1])
            ->assertSessionHas('status', fn ($s) => str_contains($s, 'Premium aktif sampai'));
        $grant = AccessGrant::sole();
        $this->assertSame($o->id, $grant->order_id);
        $this->assertTrue($grant->starts_at->equalTo(now()));
        $this->assertTrue($grant->ends_at->equalTo(now()->addDays(180)));
        $this->assertSame(Order::APPROVED, $o->fresh()->status);
        $this->assertSame('premium', app(AccessService::class)->effectiveTier($u));
        $this->assertDatabaseHas('audit_logs', ['action' => 'payment.approve', 'target_id' => $u->id]);
        // Replay (double click / resubmit) does not add anything.
        $this->post(route('admin.payments.approve', $o), ['bank_reference' => 'BCA-20261203-001', 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->subHour()->toDateTimeString(), 'account_checked' => 1])->assertSessionHas('status', fn ($s) => str_contains($s, 'sudah disetujui'));
        $r = $this->pay()->approve($admin, $o->id, $this->settle($o, ['bank_reference' => 'OTHER-REF']));
        $this->assertFalse($r['changed']);
        $this->assertSame(1, AccessGrant::count());
        $this->assertSame(1, Settlement::count());
        // Expiry: Premium stops exactly at ends_at (server time).
        $this->travelTo($grant->ends_at->copy()->subSecond());
        $this->assertSame('premium', app(AccessService::class)->effectiveTier($u));
        $this->travelTo($grant->ends_at);
        $this->assertSame('free', app(AccessService::class)->effectiveTier($u));
    }

    public function test_S28_one_transfer_cannot_pay_two_orders_and_renewal_keeps_remaining_time(): void
    {
        $this->enableSyntheticPayments(180);
        $admin = User::factory()->admin()->create();
        $u = User::factory()->create();
        $v = User::factory()->create();
        $o1 = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('1', 32));
        $o2 = $this->pay()->createOrder($v, 'test-bank-idr', str_repeat('2', 32));
        $this->pay()->approve($admin, $o1->id, $this->settle($o1, ['bank_reference' => 'SAME-TRX']));
        try {
            $this->pay()->approve($admin, $o2->id, $this->settle($o2, ['bank_reference' => 'SAME-TRX']));
            $this->fail('one transfer paid two orders');
        } catch (ActionDenied $e) {
            $this->assertSame('settlement_already_used', $e->reason);
        }
        $this->assertSame(0, AccessGrant::where('user_id', $v->id)->count());
        $this->assertTrue($o2->fresh()->isOpen());

        // Renewal 10 days later: new period starts at the end of the current one.
        $first = AccessGrant::where('user_id', $u->id)->sole();
        $this->travel(10)->days();
        $o3 = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('3', 32));
        $this->pay()->approve($admin, $o3->id, $this->settle($o3, ['bank_reference' => 'TRX-RENEW']));
        $second = AccessGrant::where('order_id', $o3->id)->sole();
        $this->assertTrue($second->starts_at->equalTo($first->ends_at));
        $this->assertTrue($second->ends_at->equalTo($first->ends_at->copy()->addDays(180)));
        $this->assertTrue(app(AccessService::class)->premiumEndsAt($u)->equalTo($first->ends_at->copy()->addDays(180)));
    }

    public function test_S29_wrong_amount_currency_or_date_never_grants(): void
    {
        $this->enableSyntheticPayments();
        $admin = User::factory()->admin()->create();
        $u = User::factory()->create();
        $o = $this->pay()->createOrder($u, 'test-bank-nzd', str_repeat('4', 32)); // NZD 1.00
        $cases = [
            ['amount' => '0.99', 'reason' => 'settlement_amount_mismatch'],
            ['amount' => '1.01', 'reason' => 'settlement_amount_mismatch'],
            ['amount' => '100', 'reason' => 'settlement_amount_mismatch'],
            ['amount' => '1.001', 'reason' => 'settlement_amount_mismatch'],
            ['amount' => 'abc', 'reason' => 'settlement_amount_mismatch'],
            ['amount' => '1', 'currency' => 'IDR', 'reason' => 'settlement_currency_mismatch'],
            ['amount' => '1.00', 'received_at' => now()->addDay()->toDateTimeString(), 'reason' => 'settlement_date_invalid'],
            ['amount' => '1.00', 'received_at' => now()->subDays(3)->toDateTimeString(), 'reason' => 'settlement_date_invalid'],
        ];
        foreach ($cases as $c) {
            $reason = $c['reason'];
            unset($c['reason']);
            try {
                $this->pay()->approve($admin, $o->id, $this->settle($o, $c));
                $this->fail('mismatch approved: '.json_encode($c));
            } catch (ActionDenied $e) {
                $this->assertSame($reason, $e->reason, json_encode($c));
            }
        }
        $this->assertSame(0, AccessGrant::count());
        $this->assertSame(0, Settlement::count());
        $this->pay()->clarify($admin, $o->id, 'Nominal yang masuk NZD 0.99, mohon konfirmasi');
        $this->assertSame(Order::CLARIFICATION, $o->fresh()->status);
        $this->loginAs($u, false, false)->get(route('orders.show', $o))->assertSee('Admin meminta klarifikasi')->assertSee('Saya sudah bayar');
        $this->pay()->reject($admin, $o->id, 'Dana tidak ditemukan pada mutasi');
        $this->assertSame(Order::REJECTED, $o->fresh()->status);
        $this->assertSame(0, AccessGrant::count());
    }

    public function test_S30_revoke_is_owner_only_with_reason_and_ledger_stays(): void
    {
        $this->enableSyntheticPayments();
        $owner = User::factory()->owner()->withMfa()->create();
        $admin = User::factory()->admin()->create();
        $u = User::factory()->create();
        $o = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('5', 32));
        $this->pay()->approve($admin, $o->id, $this->settle($o));
        try {
            app(AccountService::class)->revokePremium($admin, $u->id, 'admin mencoba');
            $this->fail('admin revoked');
        } catch (ActionDenied $e) {
            $this->assertSame('owner_only', $e->reason);
        }
        try {
            app(AccountService::class)->revokePremium($owner, $u->id, '');
            $this->fail('revoke without reason');
        } catch (ActionDenied $e) {
            $this->assertSame('reason_required', $e->reason);
        }
        $this->loginAs($owner)->post(route('admin.users.revoke', $u), ['reason' => 'refund disetujui Owner', 'confirm' => 1])->assertSessionHasNoErrors();
        $this->assertSame('free', app(AccessService::class)->effectiveTier($u));
        $g = AccessGrant::sole();
        $this->assertSame('revoked', $g->status);
        $this->assertSame('refund disetujui Owner', $g->revoke_reason);
        $this->assertSame(Order::APPROVED, $o->fresh()->status);
        $this->assertSame(1, Settlement::count());
        $this->get(route('admin.grants'))->assertOk()->assertSee('revoked');
    }

    public function test_admin_payment_queue_and_premium_filter_excludes_suspended(): void
    {
        $this->enableSyntheticPayments();
        $admin = User::factory()->admin()->withMfa()->create();
        $p = User::factory()->create(['email' => 'premium@example.test']);
        $s = User::factory()->create(['email' => 'suspended@example.test']);
        foreach ([$p, $s] as $u) {
            AccessGrant::create(['user_id' => $u->id, 'source' => 'owner_grant', 'starts_at' => now()->subDay(), 'ends_at' => now()->addDay(), 'status' => 'granted']);
        }
        $s->forceFill(['status' => 'suspended'])->save();
        $this->loginAs($admin)->get('/admin/users?premium=premium')->assertSee('premium@example.test')->assertDontSee('suspended@example.test');
        $this->get('/admin/users?status=suspended')->assertSee('suspended@example.test')->assertDontSee('premium@example.test');
        $this->get('/admin/users?q=premium@')->assertSee('premium@example.test');
        $this->get('/admin/users?role=admin')->assertSee($admin->email)->assertDontSee('premium@example.test');
        $o = $this->pay()->createOrder(User::factory()->create(), 'test-bank-idr', str_repeat('6', 32));
        $this->get('/admin/payments')->assertSee($o->public_id);
        $this->get('/admin')->assertOk()->assertSee(__('business.queue'));
        $this->get('/admin/audit')->assertOk();
    }

    public function test_money_parsing_never_uses_floats(): void
    {
        $this->assertSame(200000, \App\Billing\Money::parse('200000', 0));
        $this->assertSame(2000, \App\Billing\Money::parse('20', 2));
        $this->assertSame(2000, \App\Billing\Money::parse('20.00', 2));
        $this->assertSame(2050, \App\Billing\Money::parse('20,5', 2));
        $this->assertNull(\App\Billing\Money::parse('20.001', 2));
        $this->assertNull(\App\Billing\Money::parse('-20', 2));
        $this->assertSame('Rp200.000 IDR', \App\Billing\Money::format(200000, 'IDR', 0));
        $this->assertSame('NZD 20', \App\Billing\Money::format(2000, 'NZD', 2));
    }
}
