<?php

namespace Tests\Feature;

use App\Accounts\AccessService;
use App\Accounts\AccountService;
use App\Accounts\ActionDenied;
use App\Models\AccessGrant;
use App\Models\AuditLog;
use App\Models\Order;
use App\Models\Settlement;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\StudioFixture;
use Tests\TestCase;

/** S14–S18, S46: Suspend → revoke → Free; Unsuspend stays Free; typed-email hard delete. */
class SuspendAndDeleteTest extends TestCase
{
    use RefreshDatabase, StudioFixture;

    private function premiumUser(int $days = 30, int $scheduledDays = 0): User
    {
        $u = User::factory()->create();
        AccessGrant::create(['user_id' => $u->id, 'source' => 'owner_grant', 'starts_at' => now()->subDay(), 'ends_at' => now()->addDays($days), 'status' => 'granted']);
        if ($scheduledDays) {
            AccessGrant::create(['user_id' => $u->id, 'source' => 'owner_grant', 'starts_at' => now()->addDays($days), 'ends_at' => now()->addDays($days + $scheduledDays), 'status' => 'granted']);
        }

        return $u;
    }

    public function test_S14_suspend_premium_revokes_all_grants_ends_sessions_and_blocks_studio(): void
    {
        $this->installFakeStudio();
        $admin = User::factory()->admin()->withMfa()->create();
        $u = $this->premiumUser(30, 60);
        $u->forceFill(['password' => 'correct-horse-1'])->save();
        $order = Order::create(['public_id' => 'ORDKEEP0000000000000000001', 'user_id' => $u->id, 'idempotency_key' => 'k1', 'status' => 'approved', 'plan_code' => 'p', 'plan_name' => 'P', 'plan_version' => '1', 'duration_days' => 30, 'payment_profile' => 'SYNTHETIC_TEST', 'method_code' => 'm', 'bank_name' => 'B', 'account_number' => '0', 'recipient_name' => 'R', 'amount_minor' => 1, 'currency' => 'IDR', 'currency_scale' => 0, 'policy_version' => 'x', 'snapshot' => []]);
        Settlement::create(['order_id' => $order->id, 'account_number' => '0', 'bank_reference' => 'REF-1', 'amount_minor' => 1, 'currency' => 'IDR', 'received_at' => now()]);

        // The user has a live session that can open the studio.
        $this->loginAs($u, false, false)->get('/studio/assets/index-ABC123.js')->assertOk();
        DB::table('sessions')->insert(['id' => 'u-session', 'user_id' => $u->id, 'payload' => '', 'last_activity' => time()]);
        $stampBefore = $u->fresh()->security_stamp;

        $this->loginAs($admin)->get(route('admin.users.confirm', [$u, 'suspend']))->assertOk()->assertSee('Suspend akun dan cabut Premium')->assertSee('sisa masa berbayar hilang');
        $this->post(route('admin.users.suspend', $u), ['reason' => 'pelanggaran ketentuan', 'confirm' => 1])->assertSessionHasNoErrors();

        $fresh = $u->fresh();
        $this->assertSame('suspended', $fresh->status);
        $this->assertNotSame($stampBefore, $fresh->security_stamp);
        $this->assertSame(0, AccessGrant::where('user_id', $u->id)->where('status', 'granted')->count());
        $this->assertSame(2, AccessGrant::where('user_id', $u->id)->where('status', 'revoked')->count());
        $this->assertSame('free', app(AccessService::class)->effectiveTier($fresh));
        $this->assertSame(0, DB::table('sessions')->where('user_id', $u->id)->count());
        // Ledger untouched.
        $this->assertSame('approved', $order->fresh()->status);
        $this->assertSame(1, Settlement::count());
        $audit = AuditLog::where('action', 'user.suspend')->sole();
        $this->assertSame('pelanggaran ketentuan', $audit->reason);
        $this->assertCount(2, $audit->meta['revoked_grant_ids']);

        // Old session (old stamp) is refused for studio bytes, cannot log in again.
        auth()->logout();
        $this->actingAs($fresh)->withSession(['security_stamp' => $stampBefore])->get('/studio/assets/index-ABC123.js')->assertStatus(401);
        $this->post('/logout');
        $this->post('/login', ['email' => $u->email, 'password' => 'correct-horse-1'])->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_S15_unsuspend_keeps_free_and_owner_grant_is_a_new_recorded_decision(): void
    {
        $this->installFakeStudio();
        $owner = User::factory()->owner()->withMfa()->create();
        $u = $this->premiumUser(30);
        $svc = app(AccountService::class);
        $svc->suspend($owner, $u->id, 'investigasi');
        $svc->unsuspend($owner, $u->id, 'investigasi selesai');
        $fresh = $u->fresh();
        $this->assertSame('active', $fresh->status);
        $this->assertSame('free', app(AccessService::class)->effectiveTier($fresh));
        $this->loginAs($fresh, false, false)->get('/studio/assets/index-ABC123.js')->assertStatus(403);
        $this->get('/account')->assertSee('Free');

        $grant = $svc->grantPremium($owner, $u->id, 10, 'kompensasi setelah investigasi');
        $this->assertSame('owner_grant', $grant->source);
        $this->assertNull($grant->order_id);
        $this->assertSame(0, Settlement::count()); // no fake settlement
        $this->assertSame(0, Order::count());
        $this->assertSame('premium', app(AccessService::class)->effectiveTier($fresh->fresh()));
        $this->assertDatabaseHas('audit_logs', ['action' => 'premium.owner_grant', 'target_id' => $u->id]);
    }

    public function test_S16_suspend_is_idempotent(): void
    {
        $admin = User::factory()->admin()->create();
        $u = $this->premiumUser();
        $svc = app(AccountService::class);
        $first = $svc->suspend($admin, $u->id, 'pertama kali');
        $second = $svc->suspend($admin, $u->id, 'kedua kali');
        $this->assertTrue($first['changed']);
        $this->assertFalse($second['changed']);
        $this->assertSame(1, AuditLog::where('action', 'user.suspend')->count());
        $this->assertSame(1, AccessGrant::where('status', 'revoked')->count());
    }

    public function test_pending_order_cannot_be_approved_for_a_suspended_account(): void
    {
        $this->enableSyntheticPayments();
        $admin = User::factory()->admin()->create();
        $u = User::factory()->create();
        $order = app(\App\Billing\PaymentService::class)->createOrder($u, 'test-bank-idr', str_repeat('a', 32));
        app(AccountService::class)->suspend($admin, $u->id, 'akun bermasalah');
        try {
            app(\App\Billing\PaymentService::class)->approve($admin, $order->id, ['bank_reference' => 'TRX-1', 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->toDateTimeString(), 'account_checked' => true]);
            $this->fail('approved for suspended');
        } catch (ActionDenied $e) {
            $this->assertSame('customer_suspended', $e->reason);
        }
        $this->assertSame(0, AccessGrant::count());
    }

    public function test_S17_hard_delete_user_with_typed_email_reason_and_reauth(): void
    {
        $admin = User::factory()->admin()->withMfa()->create(['password' => 'correct-horse-1']);
        $u = $this->premiumUser();
        $order = Order::create(['public_id' => 'ORDKEEP0000000000000000002', 'user_id' => $u->id, 'idempotency_key' => 'k2', 'status' => 'approved', 'plan_code' => 'p', 'plan_name' => 'P', 'plan_version' => '1', 'duration_days' => 30, 'payment_profile' => 'SYNTHETIC_TEST', 'method_code' => 'm', 'bank_name' => 'B', 'account_number' => '0', 'recipient_name' => 'R', 'amount_minor' => 1, 'currency' => 'IDR', 'currency_scale' => 0, 'policy_version' => 'x', 'snapshot' => []]);
        Settlement::create(['order_id' => $order->id, 'account_number' => '0', 'bank_reference' => 'REF-2', 'amount_minor' => 1, 'currency' => 'IDR', 'received_at' => now()]);
        DB::table('sessions')->insert(['id' => 'del-session', 'user_id' => $u->id, 'payload' => '', 'last_activity' => time()]);
        DB::table('password_reset_tokens')->insert(['email' => $u->email, 'token' => 'x', 'created_at' => now()]);

        $this->loginAs($admin)->get(route('admin.users.confirm', [$u, 'delete']))->assertOk()->assertSee('Permanen—tidak dapat dibatalkan')->assertSee('perangkat pengguna');
        // Wrong typed email → nothing deleted.
        $this->post(route('admin.users.delete', $u), ['typed_email' => 'other@example.test', 'reason' => 'permintaan pengguna', 'understand' => 1, 'password' => 'correct-horse-1', 'code' => $this->totp()])->assertSessionHasErrors('action');
        $this->assertModelExists($u);
        // Missing reauth (wrong password) → nothing deleted.
        $this->post(route('admin.users.delete', $u), ['typed_email' => $u->email, 'reason' => 'permintaan pengguna', 'understand' => 1, 'password' => 'wrong', 'code' => $this->totp(offsetSteps: 1)])->assertSessionHasErrors('password');
        $this->assertModelExists($u);
        // Missing reason → nothing deleted.
        $this->post(route('admin.users.delete', $u), ['typed_email' => $u->email, 'reason' => '', 'understand' => 1, 'password' => 'correct-horse-1', 'code' => $this->totp(offsetSteps: 1)])->assertSessionHasErrors('reason');
        $this->assertModelExists($u);

        $email = $u->email;
        $this->post(route('admin.users.delete', $u), ['typed_email' => strtoupper($email), 'reason' => 'permintaan pengguna', 'understand' => 1, 'password' => 'correct-horse-1', 'code' => $this->totp(offsetSteps: 1)])->assertRedirect(route('admin.users.index'));
        $this->assertModelMissing($u);
        $this->assertSame(0, DB::table('sessions')->where('user_id', $u->id)->count());
        $this->assertSame(0, DB::table('password_reset_tokens')->where('email', $email)->count());
        // Financial history retained and pseudonymised.
        $kept = $order->fresh();
        $this->assertNull($kept->user_id);
        $this->assertStringStartsWith('subj_', $kept->customer_ref);
        $this->assertSame(1, Settlement::count());
        $this->assertSame(1, AccessGrant::whereNull('user_id')->where('subject_ref', $kept->customer_ref)->count());
        $log = AuditLog::where('action', 'user.hard_delete')->sole();
        $this->assertSame($kept->customer_ref, $log->target_ref);
        $this->assertStringNotContainsString($email, json_encode(AuditLog::all()->toArray()));
        // Replay: the same request again is a clean 404, not a second delete.
        $this->post(route('admin.users.delete', $u->id), ['typed_email' => $email, 'reason' => 'permintaan pengguna', 'understand' => 1, 'password' => 'correct-horse-1', 'code' => $this->totp(offsetSteps: 2)])->assertNotFound();
        $this->assertSame(1, AuditLog::where('action', 'user.hard_delete')->count());
        // Email can register again as a brand-new Free account (identity policy: allowed).
        auth()->logout();
        $this->post('/register', ['name' => 'Again', 'email' => $email, 'password' => 'correct-horse-1', 'password_confirmation' => 'correct-horse-1'])->assertRedirect('/account');
        $this->assertSame('free', app(AccessService::class)->effectiveTier(User::firstWhere('email', $email)));
    }

    public function test_S18_hard_delete_denials_admin_on_staff_self_and_last_owner(): void
    {
        $owner = User::factory()->owner()->create();
        $admin = User::factory()->admin()->create();
        $admin2 = User::factory()->admin()->create();
        $svc = app(AccountService::class);
        foreach ([[$admin, $admin2, 'owner_only'], [$admin, $owner, 'owner_only'], [$admin, $admin, 'self_action'], [$owner, $owner, 'self_action']] as [$actor, $target, $reason]) {
            try {
                $svc->hardDelete($actor, $target->id, $target->email, 'alasan pengujian');
                $this->fail('expected denial');
            } catch (ActionDenied $e) {
                $this->assertSame($reason, $e->reason);
            }
        }
        $this->assertSame(3, User::count());
        // Owner may delete another staff member.
        $svc->hardDelete($owner, $admin2->id, $admin2->email, 'staf keluar');
        $this->assertModelMissing($admin2);
    }

    public function test_S46_hard_delete_has_no_reach_into_device_storage(): void
    {
        // The server has no table/route that holds manuscripts; deletion touches only server rows.
        $tables = collect(DB::select("select name from sqlite_master where type='table'"))->pluck('name')->all();
        foreach ($tables as $t) {
            $this->assertDoesNotMatchRegularExpression('/manuscript|novel_?project|note|revision|chapter/i', $t);
        }
        $this->get(route('admin.users.confirm', [User::factory()->create(), 'delete']))->assertRedirect(); // guests cannot even see it
        $owner = User::factory()->owner()->withMfa()->create();
        $target = User::factory()->create();
        $this->loginAs($owner)->get(route('admin.users.confirm', [$target, 'delete']))->assertSee('TIDAK dapat dihapus: naskah, Notes dan cadangan .novelproject di perangkat pengguna');
    }
}
