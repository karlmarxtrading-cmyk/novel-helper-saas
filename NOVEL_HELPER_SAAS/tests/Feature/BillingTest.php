<?php

namespace Tests\Feature;

use App\Accounts\AccessService;
use App\Accounts\AccountService;
use App\Accounts\ActionDenied;
use App\Billing\PaymentConfig;
use App\Billing\PaymentService;
use App\Models\AccessGrant;
use App\Models\AuditLog;
use App\Models\Order;
use App\Models\Settlement;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** S24–S31, S43: manual transfer, manual and settlement-backed activation, idempotency, canon data. */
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

    public function test_S26_legacy_settlement_still_requires_evidence(): void
    {
        $this->enableSyntheticPayments();
        $staff = User::factory()->admin()->withMfa()->create();
        $buyer = User::factory()->create();
        $order = $this->pay()->createOrder($buyer, 'test-bank-idr', str_repeat('y', 32));
        foreach ([['account_checked' => false, 'bank_reference' => 'REF1', 'reason' => 'settlement_not_verified'],
                  ['account_checked' => true, 'bank_reference' => '', 'reason' => 'settlement_reference_required']] as $data) {
            try {
                $this->pay()->approve($staff, $order->id, $data);
                $this->fail('Settlement accepted without bank evidence');
            } catch (ActionDenied $e) {
                $this->assertSame($data['reason'], $e->reason);
            }
        }
        $this->assertDatabaseCount('settlements', 0);
        $this->assertDatabaseCount('access_grants', 0);
    }

    public function test_failed_audit_rolls_back_the_manual_approval_and_grant(): void
    {
        $this->enableSyntheticPayments();
        $buyer = User::factory()->create();
        $staff = User::factory()->admin()->withMfa()->create();
        $order = $this->pay()->createOrder($buyer, 'test-bank-idr', str_repeat('l', 32));
        $this->pay()->claim($buyer, $order);
        AuditLog::creating(function (AuditLog $entry) {
            if ($entry->action === 'payment.approve') {
                throw new \RuntimeException('QA audit unavailable');
            }
        });
        try {
            $this->pay()->approveManual($staff, $order->id);
            $this->fail('Approval survived an unavailable audit log');
        } catch (\RuntimeException $e) {
            $this->assertSame('QA audit unavailable', $e->getMessage());
        }
        $this->assertSame(Order::PENDING, $order->fresh()->status);
        $this->assertNull($order->fresh()->approval_mode);
        $this->assertDatabaseCount('access_grants', 0);
        $this->assertDatabaseCount('settlements', 0);
        $this->assertSame(0, AuditLog::where('action', 'payment.approve')->count());
    }

    public function test_manual_access_requires_active_staff_mfa_a_valid_stamp_and_changed_password(): void
    {
        $this->enableSyntheticPayments();
        $buyer = User::factory()->create();
        $order = $this->pay()->createOrder($buyer, 'test-bank-idr', str_repeat('a', 32));
        $this->pay()->claim($buyer, $order);
        $url = route('admin.payments.approve', $order);
        $staff = User::factory()->admin()->withMfa()->create();
        $this->post($url)->assertRedirect(route('login'));
        $this->loginAs($buyer)->post($url)->assertForbidden();
        $this->loginAs(User::factory()->admin()->create())->post($url)->assertRedirect(route('mfa.setup'));
        $this->loginAs($staff, false)->withSession(['mfa_passed_at'=>null])->post($url)->assertRedirect(route('mfa.challenge'));
        $this->loginAs($staff)->withSession(['security_stamp' => 'expired'])->post($url)->assertRedirect(route('login'));
        $this->loginAs(User::factory()->admin()->withMfa()->suspended()->create())->post($url)->assertRedirect(route('login'));
        $this->loginAs(User::factory()->owner()->withMfa()->create(['must_change_password' => true]))->post($url)->assertRedirect(route('password.change'));
        $this->assertDatabaseCount('access_grants', 0);
        $this->assertSame(Order::PENDING, $order->fresh()->status);
    }

    public function test_manual_approval_requires_claim_and_valid_state_and_target(): void
    {
        $this->enableSyntheticPayments();
        $staff = User::factory()->owner()->withMfa()->create();
        $buyer = User::factory()->create();
        $o = $this->pay()->createOrder($buyer, 'test-bank-idr', str_repeat('f', 32));
        $url = route('admin.payments.approve', $o);
        $this->loginAs($staff)->get(route('admin.payments.index'))->assertDontSee($url);
        $this->get(route('admin.payments.show', $o))->assertDontSee($url);
        foreach ([[Order::AWAITING,null],[Order::CLARIFICATION,null],[Order::PENDING,null],
                  [Order::CANCELLED,now()],[Order::REJECTED,now()]] as [$state,$claimed]) {
            $o->update(['status' => $state, 'claimed_at' => $claimed]);
            $this->post($url)->assertSessionHasErrors('action');
            $this->assertSame($state, $o->fresh()->status);
        }
        $o->update(['status' => Order::PENDING, 'claimed_at' => now()]);
        $buyer->forceFill(['status' => 'suspended'])->save();
        $this->post($url)->assertSessionHasErrors('action');
        $self = $this->pay()->createOrder($staff, 'test-bank-idr', str_repeat('m', 32));
        $this->pay()->claim($staff, $self);
        $this->post(route('admin.payments.approve', $self))->assertSessionHasErrors('action');
        $this->assertDatabaseCount('access_grants', 0);
        $this->assertSame(0, AuditLog::where('action', 'payment.approve')->count());
    }

    public function test_manual_clarification_renewal_uses_snapshot_and_preserves_reauth_for_other_decisions(): void
    {
        $this->enableSyntheticPayments(41);
        $staff = User::factory()->owner()->withMfa()->create();
        $buyer = User::factory()->create();
        $o = $this->pay()->createOrder($buyer, 'test-bank-idr', str_repeat('e', 32));
        $this->pay()->claim($buyer, $o);
        $this->loginAs($staff)->post(route('admin.payments.clarify', $o), ['reason'=>'Periksa catatan'])->assertSessionHasNoErrors();
        $this->assertSame(Order::CLARIFICATION, $o->fresh()->status);
        $old = AccessGrant::create(['user_id'=>$buyer->id,'source'=>'owner_grant','starts_at'=>now()->subDay(),'ends_at'=>now()->addDays(15),'status'=>'granted']);
        $this->enableSyntheticPayments(8);
        $this->withSession(['reauth_at'=>time()-700]);
        foreach (['admin.payments.reject','admin.payments.clarify'] as $route) {
            $this->post(route($route,$o), ['reason'=>'Periksa catatan'])->assertRedirect(route('admin.reauth'));
        }
        $this->post(route('admin.users.suspend',$buyer))->assertRedirect(route('admin.reauth'));
        $this->post(route('admin.payments.approve',$o), ['return_to'=>'queue','q'=>$o->public_id,'status'=>'all'])
            ->assertRedirect(route('admin.payments.index',['q'=>$o->public_id,'status'=>'all']))->assertSessionHasNoErrors();
        $new=$o->fresh()->grant;
        $this->assertTrue($new->starts_at->equalTo($old->fresh()->ends_at));
        $this->assertTrue($new->ends_at->equalTo($new->starts_at->copy()->addDays(41)));
    }

    public function test_S27_approve_once_atomic_utc_and_replay_is_idempotent(): void
    {
        $this->enableSyntheticPayments(180);
        $this->travelTo(now()->utc()->setTime(10, 0));
        $admin = User::factory()->admin()->withMfa()->create();
        $u = User::factory()->create();
        $o = $this->pay()->createOrder($u, 'test-bank-idr', str_repeat('z', 32));
        $this->pay()->claim($u, $o);
        // Even a modified request cannot supply money, a bank match, recipient or duration.
        $this->loginAs($admin)->post(route('admin.payments.approve', $o), [
            'amount' => '0', 'currency' => 'USD', 'bank_reference' => 'UNTRUSTED',
            'account_number' => 'OTHER', 'duration_days' => 9000, 'user_id' => $admin->id,
        ])
            ->assertSessionHas('status', fn ($s) => str_contains($s, 'Premium aktif sampai'));
        $grant = AccessGrant::sole();
        $this->assertSame($o->id, $grant->order_id);
        $this->assertTrue($grant->starts_at->equalTo(now()));
        $this->assertTrue($grant->ends_at->equalTo(now()->addDays(180)));
        $this->assertSame(Order::APPROVED, $o->fresh()->status);
        $this->assertSame('premium', app(AccessService::class)->effectiveTier($u));
        $this->assertDatabaseHas('audit_logs', ['action' => 'payment.approve', 'target_id' => $u->id]);
        // Replay (double click / resubmit) does not add anything.
        $this->post(route('admin.payments.approve', $o))->assertSessionHas('status', fn ($s) => str_contains($s, 'sudah disetujui'));
        $this->assertDatabaseCount('settlements', 0);
        $this->assertDatabaseCount('access_grants', 1);
        $o->refresh();
        $this->assertSame(Order::MANUAL_APPROVAL, $o->approval_mode);
        $this->assertSame([$admin->id, $u->id, 1000, 'IDR', '000-TEST-0001', 180],
            [$o->decided_by, $o->user_id, $o->amount_minor, $o->currency, $o->account_number, $o->duration_days]);
        $event = AuditLog::where('action', 'payment.approve')->sole();
        $this->assertSame([$admin->id, $o->public_id, Order::MANUAL_APPROVAL, true], [$event->actor_id, $event->meta['order'], $event->meta['mode'], $event->meta['synthetic']]);
        $this->assertTrue($o->decided_at->equalTo(now()));
        $this->assertArrayNotHasKey('settlement_id', $event->meta);
        $this->assertStringNotContainsString($o->account_number, json_encode($event->meta));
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
