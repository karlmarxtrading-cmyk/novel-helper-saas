<?php

namespace Tests\Feature;

use App\Accounts\AccountService;
use App\Accounts\ActionDenied;
use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/** S09–S13: create accounts, role limits, Owner-last, reset password, MFA + re-auth. */
class StaffAccountsTest extends TestCase
{
    use RefreshDatabase;

    private function svc(): AccountService
    {
        return app(AccountService::class);
    }

    public function test_S09_admin_creates_user_with_one_time_temporary_password(): void
    {
        $admin = User::factory()->admin()->withMfa()->create();
        $res = $this->loginAs($admin)->post('/admin/users', ['email' => 'New@Example.test', 'name' => 'Baru', 'role' => 'user']);
        $new = User::firstWhere('email', 'new@example.test');
        $res->assertRedirect(route('admin.users.show', $new))->assertSessionHas('one_time_secret');
        $temp = session('one_time_secret');
        $this->assertSame('user', $new->role);
        $this->assertTrue($new->must_change_password);
        $this->assertTrue(Hash::check($temp, $new->password));
        $this->assertStringNotContainsString($temp, json_encode(AuditLog::all()->toArray()));
        // Shown once: the page after the redirect shows it, the next visit no longer does.
        $this->get(route('admin.users.show', $new))->assertSee($temp);
        $this->get(route('admin.users.show', $new))->assertDontSee($temp);
        // First login forces the change before anything else.
        auth()->logout();
        $this->post('/login', ['email' => 'new@example.test', 'password' => $temp])->assertRedirect(route('password.change'));
        $this->get('/account')->assertRedirect(route('password.change'));
        $this->get('/studio/index.html', ['Sec-Fetch-Mode' => 'navigate'])->assertRedirect(route('password.change'));
        $this->get('/studio/assets/x.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(403);
        $this->put('/account/password', ['current_password' => $temp, 'password' => 'my-own-pass-11', 'password_confirmation' => 'my-own-pass-11'])->assertRedirect('/account');
        $this->assertFalse($new->fresh()->must_change_password);
        $this->assertSame('free', app(\App\Accounts\AccessService::class)->effectiveTier($new->fresh()));
    }

    public function test_S09_owner_creates_admin_and_owner(): void
    {
        $owner = User::factory()->owner()->withMfa()->create();
        $this->loginAs($owner)->post('/admin/users', ['email' => 'adm@example.test', 'name' => 'Adm', 'role' => 'admin'])->assertSessionHas('one_time_secret');
        $this->post('/admin/users', ['email' => 'own2@example.test', 'name' => 'Own', 'role' => 'owner'])->assertSessionHas('one_time_secret');
        $this->assertSame('admin', User::firstWhere('email', 'adm@example.test')->role);
        $this->assertSame('owner', User::firstWhere('email', 'own2@example.test')->role);
        $this->post('/admin/users', ['email' => 'ADM@example.test', 'name' => 'Dup', 'role' => 'user'])->assertSessionHasErrors('action');
    }

    public function test_S10_admin_cannot_create_staff_change_roles_or_manage_staff(): void
    {
        $admin = User::factory()->admin()->withMfa()->create();
        $otherAdmin = User::factory()->admin()->create();
        $owner = User::factory()->owner()->create();
        $user = User::factory()->create();
        $this->loginAs($admin);
        $this->post('/admin/users', ['email' => 'z@example.test', 'name' => 'Z', 'role' => 'admin'])->assertSessionHasErrors('action');
        $this->post('/admin/users', ['email' => 'z2@example.test', 'name' => 'Z', 'role' => 'owner'])->assertSessionHasErrors('action');
        $this->assertDatabaseMissing('users', ['email' => 'z@example.test']);
        $this->post(route('admin.users.role', $user), ['role' => 'admin', 'reason' => 'promote please'])->assertSessionHasErrors('action');
        $this->post(route('admin.users.role', $admin), ['role' => 'owner', 'reason' => 'self promote'])->assertSessionHasErrors('action');
        foreach ([$otherAdmin, $owner] as $staff) {
            $this->post(route('admin.users.suspend', $staff), ['reason' => 'not allowed', 'confirm' => 1])->assertSessionHasErrors('action');
            $this->post(route('admin.users.reset', $staff))->assertSessionHasErrors('action');
        }
        $this->post(route('admin.users.revoke', $user), ['reason' => 'admin revoke', 'confirm' => 1])->assertSessionHasErrors('action');
        $this->post(route('admin.users.grant', $user), ['days' => 5, 'reason' => 'admin grant', 'confirm' => 1])->assertSessionHasErrors('action');
        $this->assertSame('user', $user->fresh()->role);
        $this->assertSame('admin', $admin->fresh()->role);
        $this->assertSame('active', $owner->fresh()->status);
    }

    public function test_S11_last_owner_and_self_protection(): void
    {
        $owner = User::factory()->owner()->withMfa()->create();
        $this->expectDenied('self_action', fn () => $this->svc()->suspend($owner, $owner->id, 'self suspend'));
        $this->expectDenied('self_action', fn () => $this->svc()->changeRole($owner, $owner->id, 'user', 'self demote'));
        $this->expectDenied('self_action', fn () => $this->svc()->hardDelete($owner, $owner->id, $owner->email, 'self delete'));

        $owner2 = User::factory()->owner()->create();
        // With two owners, one may demote the other — then the remaining one is protected.
        $this->svc()->changeRole($owner, $owner2->id, 'admin', 'reduce owners');
        $this->assertSame('admin', $owner2->fresh()->role);
        $this->assertSame(1, User::where('role', 'owner')->where('status', 'active')->count());
        // Simulated race: an owner whose co-owner was already suspended cannot take the system to zero owners.
        $owner3 = User::factory()->owner()->create();
        $this->svc()->suspend($owner, $owner3->id, 'suspend co-owner');
        $this->expectDenied('not_staff', fn () => $this->svc()->suspend($owner3->fresh(), $owner->id, 'retaliation'));
        $this->assertSame('active', $owner->fresh()->status);
    }

    public function test_S11_guard_last_owner_directly(): void
    {
        // Only reachable through a race where actor and target are the last owners; exercised via a stale actor.
        $a = User::factory()->owner()->create();
        $b = User::factory()->owner()->create();
        $staleA = $a->replicate();
        $staleA->id = $a->id;
        $this->svc()->suspend($b, $a->id, 'first wins');
        $this->expectDenied('not_staff', fn () => $this->svc()->suspend($staleA, $b->id, 'second loses'));
        $this->assertSame(1, User::where('role', 'owner')->where('status', 'active')->count());
    }

    public function test_S12_reset_password_ends_sessions_and_secret_is_shown_once(): void
    {
        $admin = User::factory()->admin()->withMfa()->create();
        $user = User::factory()->create();
        DB::table('sessions')->insert(['id' => 'victim-session', 'user_id' => $user->id, 'payload' => '', 'last_activity' => time()]);
        $stamp = $user->security_stamp;
        $this->loginAs($admin)->post(route('admin.users.reset', $user))->assertSessionHas('one_time_secret');
        $temp = session('one_time_secret');
        $fresh = $user->fresh();
        $this->assertTrue(Hash::check($temp, $fresh->password));
        $this->assertTrue($fresh->must_change_password);
        $this->assertNotSame($stamp, $fresh->security_stamp);
        $this->assertSame(0, DB::table('sessions')->where('user_id', $user->id)->count());
        $this->get(route('admin.users.show', $user))->assertSee($temp);
        $this->get(route('admin.users.show', $user))->assertDontSee($temp);
    }

    public function test_S13_admin_panel_requires_mfa_enrolment_then_challenge(): void
    {
        $admin = User::factory()->admin()->create(['password' => 'correct-horse-1']);
        $this->post('/login', ['email' => $admin->email, 'password' => 'correct-horse-1'])->assertRedirect(route('mfa.setup'));
        $this->get('/admin')->assertRedirect(route('mfa.setup'));
        $this->get(route('mfa.setup'))->assertOk()->assertSee('data:image/svg+xml', false);
        $secret = session('mfa_pending_secret');
        $this->post(route('mfa.setup'), ['code' => '000000'])->assertSessionHasErrors('code');
        $this->post(route('mfa.setup'), ['code' => $this->totp($secret)])->assertRedirect(route('admin.dashboard'));
        $this->get('/admin')->assertOk();
        // New login: challenge again, wrong code refused, replayed code refused.
        $this->post('/logout');
        $this->post('/login', ['email' => $admin->email, 'password' => 'correct-horse-1'])->assertRedirect(route('mfa.challenge'));
        $this->get('/admin')->assertRedirect(route('mfa.challenge'));
        $this->post(route('mfa.challenge'), ['code' => '123456'])->assertSessionHasErrors('code');
        $code = $this->totp($secret);
        $this->post(route('mfa.challenge'), ['code' => $code])->assertRedirect();
        $this->get('/admin')->assertOk();
        $this->post('/logout');
        $this->post('/login', ['email' => $admin->email, 'password' => 'correct-horse-1']);
        $this->post(route('mfa.challenge'), ['code' => $code])->assertSessionHasErrors('code'); // replay of the same time step
    }

    public function test_S13_sensitive_actions_require_recent_reauth_with_password_and_totp(): void
    {
        $admin = User::factory()->admin()->withMfa()->create(['password' => 'correct-horse-1']);
        $user = User::factory()->create();
        $this->loginAs($admin, true, false)
            ->from(route('admin.users.confirm', [$user, 'suspend']))
            ->post(route('admin.users.suspend', $user), ['reason' => 'abuse reported', 'confirm' => 1])
            ->assertRedirect(route('admin.reauth'));
        $this->assertSame('active', $user->fresh()->status); // nothing happened
        $this->post(route('admin.reauth'), ['password' => 'wrong', 'code' => $this->totp()])->assertSessionHasErrors('password');
        $this->post(route('admin.reauth'), ['password' => 'correct-horse-1', 'code' => '000000'])->assertSessionHasErrors('password');
        $this->post(route('admin.reauth'), ['password' => 'correct-horse-1', 'code' => $this->totp()])->assertRedirect(route('admin.users.confirm', [$user, 'suspend']));
        $this->post(route('admin.users.suspend', $user), ['reason' => 'abuse reported', 'confirm' => 1])->assertSessionHasNoErrors();
        $this->assertSame('suspended', $user->fresh()->status);
    }

    public function test_non_staff_cannot_open_admin(): void
    {
        $user = User::factory()->create();
        $this->loginAs($user)->get('/admin')->assertForbidden();
        $this->post('/admin/users', ['email' => 'q@example.test', 'name' => 'Q', 'role' => 'user'])->assertForbidden();
        $this->assertDatabaseMissing('users', ['email' => 'q@example.test']);
        $this->get('/admin/audit')->assertForbidden();
    }

    public function test_audit_is_append_only(): void
    {
        $owner = User::factory()->owner()->create();
        $log = app(\App\Accounts\AuditLogger::class)->record($owner, 'test.action', $owner);
        $this->expectException(\LogicException::class);
        $log->update(['action' => 'tampered']);
    }

    public function test_owner_bootstrap_command_only_once(): void
    {
        $this->artisan('owner:bootstrap', ['email' => 'Boss@Example.test'])->assertSuccessful();
        $boss = User::firstWhere('email', 'boss@example.test');
        $this->assertSame('owner', $boss->role);
        $this->assertTrue($boss->must_change_password);
        $this->artisan('owner:bootstrap', ['email' => 'second@example.test'])->assertFailed();
        $this->assertDatabaseMissing('users', ['email' => 'second@example.test']);
    }

    private function expectDenied(string $reason, callable $fn): void
    {
        try {
            $fn();
            $this->fail("Expected ActionDenied({$reason})");
        } catch (ActionDenied $e) {
            $this->assertSame($reason, $e->reason);
        }
    }
}
