<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

/** S03–S08: email + password only, dashboard without verification, honest mail errors. */
class AuthTest extends TestCase
{
    use RefreshDatabase;

    public function test_S03_register_creates_role_user_and_opens_dashboard(): void
    {
        Notification::fake();
        $this->post('/register', ['name' => 'Penulis', 'email' => ' Penulis@Example.TEST ', 'password' => 'correct-horse-1', 'password_confirmation' => 'correct-horse-1'])
            ->assertRedirect('/account');
        $user = User::firstWhere('email', 'penulis@example.test');
        $this->assertSame('user', $user->role);
        $this->assertSame('active', $user->status);
        $this->assertAuthenticatedAs($user);
        Notification::assertSentTo($user, VerifyEmail::class);
        $this->get('/account')->assertOk()->assertSee('Free')->assertSee('Email belum terverifikasi');
    }

    public function test_S08_register_ignores_posted_role_and_status(): void
    {
        $this->post('/register', ['name' => 'X', 'email' => 'x@example.test', 'password' => 'correct-horse-1', 'password_confirmation' => 'correct-horse-1', 'role' => 'owner', 'status' => 'active', 'must_change_password' => 0, 'staff_studio_access_until' => '2099-01-01']);
        $u = User::firstWhere('email', 'x@example.test');
        $this->assertSame('user', $u->role);
        $this->assertNull($u->staff_studio_access_until);
        $this->assertSame(0, User::where('role', '!=', 'user')->count());
    }

    public function test_S05_unverified_user_reaches_dashboard_without_verify_loop(): void
    {
        $u = User::factory()->unverified()->create();
        $this->loginAs($u, false, false)->get('/account')->assertOk()->assertDontSee('<meta http-equiv="refresh"', false);
        $this->get('/account/upgrade')->assertOk();
    }

    public function test_S04_login_success_wrong_password_and_rate_limit(): void
    {
        $u = User::factory()->create(['email' => 'a@example.test', 'password' => 'correct-horse-1']);
        $this->post('/login', ['email' => 'a@example.test', 'password' => 'nope'])->assertSessionHasErrors(['email' => 'Email atau kata sandi salah.']);
        $this->post('/login', ['email' => 'unknown@example.test', 'password' => 'nope'])->assertSessionHasErrors(['email' => 'Email atau kata sandi salah.']);
        $this->assertGuest();
        $this->post('/login', ['email' => 'A@Example.test', 'password' => 'correct-horse-1'])->assertRedirect('/account');
        $this->assertAuthenticatedAs($u);
        $this->assertSame($u->fresh()->security_stamp, session('security_stamp'));
        auth()->logout();
        for ($i = 0; $i < 5; $i++) {
            $this->post('/login', ['email' => 'a@example.test', 'password' => 'bad']);
        }
        $this->post('/login', ['email' => 'a@example.test', 'password' => 'correct-horse-1'])->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_S04_login_form_has_only_email_password_and_csrf(): void
    {
        $html = $this->get('/login')->assertOk()->getContent();
        $this->assertStringContainsString('name="_token"', $html);
        $this->assertStringContainsString('name="email"', $html);
        $this->assertStringContainsString('name="password"', $html);
        foreach (['passkey', 'magic', 'Google', 'GitHub', 'SSO', 'Continue with'] as $banned) {
            $this->assertStringNotContainsStringIgnoringCase($banned, $html);
        }
        $this->assertContains(\Illuminate\Foundation\Http\Middleware\PreventRequestForgery::class, app(\Illuminate\Contracts\Http\Kernel::class)->getMiddlewareGroups()['web']);
    }

    public function test_suspended_account_cannot_log_in(): void
    {
        User::factory()->suspended()->create(['email' => 's@example.test', 'password' => 'correct-horse-1']);
        $this->post('/login', ['email' => 's@example.test', 'password' => 'correct-horse-1'])->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_S06_forgot_password_same_answer_and_reset_flow(): void
    {
        Notification::fake();
        $u = User::factory()->create(['email' => 'r@example.test']);
        $known = $this->post('/forgot-password', ['email' => 'r@example.test'])->assertSessionHas('status')->getSession()->get('status');
        $unknown = $this->post('/forgot-password', ['email' => 'nobody@example.test'])->getSession()->get('status');
        $this->assertSame($known, $unknown);
        $token = null;
        Notification::assertSentTo($u, ResetPassword::class, function ($n) use (&$token) {
            $token = $n->token;

            return true;
        });
        DB::table('sessions')->insert(['id' => 'old-session', 'user_id' => $u->id, 'payload' => '', 'last_activity' => time()]);
        $stamp = $u->security_stamp;
        $this->post('/reset-password', ['token' => $token, 'email' => 'r@example.test', 'password' => 'brand-new-pass-1', 'password_confirmation' => 'brand-new-pass-1'])->assertRedirect('/login');
        $this->assertNotSame($stamp, $u->fresh()->security_stamp);
        $this->assertSame(0, DB::table('sessions')->where('user_id', $u->id)->count());
        $this->post('/login', ['email' => 'r@example.test', 'password' => 'brand-new-pass-1'])->assertRedirect('/account');
    }

    public function test_S06_mailer_down_gives_honest_message_and_account_stays_intact(): void
    {
        $u = User::factory()->create(['email' => 'm@example.test']);
        Password::shouldReceive('sendResetLink')->andThrow(new \RuntimeException('smtp down'));
        $this->post('/forgot-password', ['email' => 'm@example.test'])->assertSessionHas('status', fn ($s) => str_contains($s, 'layanan email mungkin terganggu'));
        $this->assertTrue($u->fresh()->isActive());
    }

    public function test_S06_registration_survives_mail_failure(): void
    {
        config(['mail.default' => 'smtp', 'mail.mailers.smtp.host' => '127.0.0.1', 'mail.mailers.smtp.port' => 1, 'mail.mailers.smtp.timeout' => 1]);
        $this->post('/register', ['name' => 'Y', 'email' => 'y@example.test', 'password' => 'correct-horse-1', 'password_confirmation' => 'correct-horse-1'])
            ->assertRedirect('/account')->assertSessionHas('status', fn ($s) => str_contains($s, 'email verifikasi belum terkirim'));
        $this->assertDatabaseHas('users', ['email' => 'y@example.test']);
    }

    public function test_S07_logout_ends_session_and_login_again_works(): void
    {
        $u = User::factory()->create(['email' => 'l@example.test', 'password' => 'correct-horse-1']);
        $this->post('/login', ['email' => 'l@example.test', 'password' => 'correct-horse-1']);
        $this->post('/logout')->assertRedirect('/login')->assertSessionHas('status', fn ($s) => str_contains($s, 'tidak dihapus'));
        $this->assertGuest();
        $this->get('/account')->assertRedirect('/login');
        $this->post('/login', ['email' => 'l@example.test', 'password' => 'correct-horse-1'])->assertRedirect('/account');
        $this->assertAuthenticatedAs($u);
    }

    public function test_own_password_change_keeps_current_session_and_ends_others(): void
    {
        $u = User::factory()->create(['password' => 'correct-horse-1']);
        DB::table('sessions')->insert(['id' => 'other-device', 'user_id' => $u->id, 'payload' => '', 'last_activity' => time()]);
        $this->loginAs($u, false, false)->put('/account/password', ['current_password' => 'correct-horse-1', 'password' => 'another-pass-22', 'password_confirmation' => 'another-pass-22'])->assertRedirect('/account');
        $this->assertSame(0, DB::table('sessions')->where('id', 'other-device')->count());
        $this->get('/account')->assertOk(); // this session is still valid (stamp refreshed in session)
    }

    public function test_rotated_security_stamp_ends_existing_session(): void
    {
        $u = User::factory()->create();
        $this->loginAs($u, false, false)->get('/account')->assertOk();
        $u->rotateSecurityStamp();
        $u->save();
        $this->get('/account')->assertRedirect('/login');
        $this->assertGuest();
    }

    public function test_public_pages_are_open_and_carry_portal_csp(): void
    {
        foreach (['/', '/pricing', '/support', '/terms', '/privacy', '/payment-policy', '/login', '/register'] as $url) {
            $res = $this->get($url)->assertOk();
            $this->assertStringContainsString("form-action 'self'", $res->headers->get('Content-Security-Policy'), $url);
            $this->assertStringNotContainsString("form-action 'none'", $res->headers->get('Content-Security-Policy'), $url);
            $this->assertSame('DENY', $res->headers->get('X-Frame-Options'));
        }
    }

    public function test_language_switch_en(): void
    {
        $this->get('/login?lang=en')->assertOk()->assertSee('Forgot password')->assertSee('Log in');
        $this->get('/login')->assertSee('Forgot password');
        $this->get('/login?lang=id')->assertSee('Lupa kata sandi');
    }
}
