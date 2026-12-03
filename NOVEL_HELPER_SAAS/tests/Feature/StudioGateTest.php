<?php

namespace Tests\Feature;

use App\Models\AccessGrant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Testing\TestResponse;
use Tests\Support\StudioFixture;
use Tests\TestCase;

/** S19–S23, S35 (server side), S38–S39: every studio byte is behind the server gate. */
class StudioGateTest extends TestCase
{
    use RefreshDatabase, StudioFixture;

    private const PATHS = ['', 'index.html', 'sw.js', 'assets/index-ABC123.js', 'assets/index-DEF456.css', 'assets/searchWorker-XYZ789.js', 'theme-init.js', 'manifest.webmanifest', 'icons/icon.svg'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->installFakeStudio();
    }

    /** The Laravel test client strips trailing slashes, so '/studio/' itself is sent through the kernel directly. */
    private function studio(string $path, array $headers = [], string $method = 'GET'): TestResponse
    {
        $server = [];
        foreach ($headers as $k => $v) {
            $server['HTTP_'.strtoupper(str_replace('-', '_', $k))] = $v;
        }
        $request = Request::create('http://localhost/studio/'.$path, $method, [], $this->defaultCookies ?? [], [], $server);
        $response = $this->app->make(\Illuminate\Contracts\Http\Kernel::class)->handle($request);

        return TestResponse::fromBaseResponse($response, $request);
    }

    private function premium(): User
    {
        $u = User::factory()->create();
        AccessGrant::create(['user_id' => $u->id, 'source' => 'owner_grant', 'starts_at' => now()->subMinute(), 'ends_at' => now()->addDays(3), 'status' => 'granted']);

        return $u;
    }

    private function assertNoPremiumBytes($res): void
    {
        $this->assertStringNotContainsString('PREMIUM_STUDIO_BYTES', $res->getContent());
        $this->assertStringNotContainsString('<div id="root">', $res->getContent());
    }

    public function test_S19_guest_gets_401_for_assets_and_login_redirect_for_navigation(): void
    {
        foreach (self::PATHS as $p) {
            $res = $this->studio($p, ['Sec-Fetch-Mode' => 'cors', 'Accept' => '*/*']);
            $res->assertStatus(401);
            $this->assertStringContainsString('no-store', $res->headers->get('Cache-Control'));
            $this->assertStringStartsWith('text/plain', $res->headers->get('Content-Type'));
            $this->assertNoPremiumBytes($res);
        }
        $nav = $this->studio('', ['Sec-Fetch-Mode' => 'navigate', 'Accept' => 'text/html']);
        $nav->assertRedirect(route('login'));
        $this->assertNoPremiumBytes($nav);
        // The same navigation re-issued by the studio service worker (mode same-origin, dest document).
        $viaSw = $this->studio('', ['Sec-Fetch-Mode' => 'same-origin', 'Sec-Fetch-Dest' => 'document']);
        $viaSw->assertRedirect(route('login'));
        $this->assertNoPremiumBytes($viaSw);
        // A script asking for a non-shell path with dest=document still gets a hard 401.
        $this->studio('assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'same-origin', 'Sec-Fetch-Dest' => 'document'])->assertStatus(401);
        $this->get('/studio')->assertRedirect('/studio/');
    }

    public function test_S19_free_user_gets_403_and_upgrade_redirect(): void
    {
        $free = User::factory()->create();
        $this->loginAs($free, false, false);
        foreach (self::PATHS as $p) {
            $res = $this->studio($p, ['Sec-Fetch-Mode' => 'no-cors']);
            $res->assertStatus(403);
            $this->assertNoPremiumBytes($res);
        }
        $this->studio('', ['Sec-Fetch-Mode' => 'navigate'])->assertRedirect(route('upgrade', ['from' => 'studio']));
        $this->get('/account')->assertSee('perlu Premium')->assertSee(route('upgrade'), false);
    }

    public function test_S20_pending_expired_suspended_and_revoked_are_denied(): void
    {
        $this->enableSyntheticPayments();
        $pending = User::factory()->create();
        $order = app(\App\Billing\PaymentService::class)->createOrder($pending, 'test-bank-idr', str_repeat('p', 32));
        app(\App\Billing\PaymentService::class)->claim($pending, $order);
        $expired = User::factory()->create();
        AccessGrant::create(['user_id' => $expired->id, 'source' => 'owner_grant', 'starts_at' => now()->subDays(10), 'ends_at' => now()->subSecond(), 'status' => 'granted']);
        $scheduled = User::factory()->create();
        AccessGrant::create(['user_id' => $scheduled->id, 'source' => 'owner_grant', 'starts_at' => now()->addDay(), 'ends_at' => now()->addDays(5), 'status' => 'granted']);
        $revoked = User::factory()->create();
        AccessGrant::create(['user_id' => $revoked->id, 'source' => 'owner_grant', 'starts_at' => now()->subDay(), 'ends_at' => now()->addDays(5), 'status' => 'revoked']);
        foreach ([$pending, $expired, $scheduled, $revoked] as $u) {
            $this->loginAs($u, false, false);
            foreach (self::PATHS as $p) {
                $this->assertNoPremiumBytes($this->studio($p, ['Sec-Fetch-Mode' => 'cors'])->assertStatus(403));
            }
            auth()->logout();
        }
        $suspended = $this->premium();
        $suspended->forceFill(['status' => 'suspended'])->save();
        $this->loginAs($suspended, false, false)->get('/studio/assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(401);
    }

    public function test_S21_premium_gets_every_file_with_true_mime_and_private_headers(): void
    {
        $this->loginAs($this->premium(), false, false);
        $mimes = ['' => 'text/html', 'index.html' => 'text/html', 'sw.js' => 'text/javascript', 'assets/index-ABC123.js' => 'text/javascript', 'assets/index-DEF456.css' => 'text/css', 'theme-init.js' => 'text/javascript', 'manifest.webmanifest' => 'application/manifest+json', 'icons/icon.svg' => 'image/svg+xml'];
        foreach ($mimes as $p => $mime) {
            $res = $this->studio($p)->assertOk();
            $this->assertStringStartsWith($mime, $res->headers->get('Content-Type'), $p);
            $this->assertStringContainsString('private', $res->headers->get('Cache-Control'));
            $this->assertStringContainsString('no-cache', $res->headers->get('Cache-Control'));
            $this->assertStringContainsString('no-transform', $res->headers->get('Cache-Control'));
            $res->assertHeader('CDN-Cache-Control', 'no-store');
            $this->assertStringNotContainsString('public', $res->headers->get('Cache-Control'));
            $this->assertSame('Cookie', $res->headers->get('Vary'));
            $this->assertSame('nosniff', $res->headers->get('X-Content-Type-Options'));
            $this->assertStringContainsString("form-action 'none'", $res->headers->get('Content-Security-Policy'), 'editor CSP only on studio');
            $this->assertNotNull($res->headers->get('ETag'));
        }
        $this->assertStringContainsString('PREMIUM_STUDIO_BYTES', $this->get('/studio/assets/index-ABC123.js')->getContent());
        // Host files of the static build are never served, even to Premium.
        $this->get('/studio/_headers')->assertNotFound();
        $this->get('/studio/404.html')->assertNotFound();
        $this->get('/studio/.studio-manifest.json')->assertNotFound();
        $this->get('/account')->assertSee('href="/studio/"', false);
    }

    public function test_S22_aliases_traversal_head_range_304_query_and_alternate_host(): void
    {
        foreach (['/studio/assets/../index.html', '/studio/%2e%2e/.env', '/studio/assets%2Findex-ABC123.js', '/studio//index.html', '/studio/INDEX.HTML', '/studio/assets/index-ABC123.js.map', '/studio/../.env'] as $url) {
            $res = $this->get($url, ['Sec-Fetch-Mode' => 'cors']);
            $this->assertContains($res->status(), [401, 404], $url);
            $this->assertNoPremiumBytes($res);
        }
        $this->call('HEAD', '/studio/assets/index-ABC123.js')->assertStatus(401);
        $this->get('/studio/assets/index-ABC123.js', ['Range' => 'bytes=0-5'])->assertStatus(401);
        $this->get('/studio/index.html?v=1', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(401);
        $this->get('http://alternate-host.test/studio/assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(401);
        $this->post('/studio/index.html')->assertStatus(405);

        $premium = $this->premium();
        $this->loginAs($premium, false, false);
        $first = $this->get('/studio/assets/index-ABC123.js')->assertOk();
        $head = $this->head('/studio/assets/index-ABC123.js')->assertOk();
        $this->assertStringContainsString('no-store', $head->headers->get('Cache-Control'));
        $etag = $first->headers->get('ETag');
        $this->get('/studio/assets/index-ABC123.js', ['If-None-Match' => $etag])->assertStatus(304);
        foreach (['/studio/assets%2Findex-ABC123.js', '/studio//index.html', '/studio/INDEX.HTML', '/studio/assets/index-ABC123.js.map', '/studio/%2e%2e/.env', '/studio/.env'] as $url) {
            $this->get($url)->assertNotFound();
        }
        // 304 is only given after the gate: once Free, the same ETag gets 403.
        AccessGrant::query()->update(['status' => 'revoked']);
        $this->get('/studio/assets/index-ABC123.js', ['If-None-Match' => $etag, 'Sec-Fetch-Mode' => 'cors'])->assertStatus(403);
        // With TRUSTED_HOSTS configured, an unknown Host is refused outright (tested in deployment config).
    }

    public function test_S23_two_accounts_same_browser_server_refuses_b_after_a_logs_out(): void
    {
        $a = $this->premium();
        $b = User::factory()->create();
        $this->loginAs($a, false, false)->get('/studio/assets/index-ABC123.js')->assertOk();
        $this->post('/logout');
        $this->get('/studio/assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(401);
        $this->loginAs($b, false, false)->get('/studio/assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(403);
        $this->get('/support')->assertSee('akun lain di profil browser yang sama dapat melihat pustaka lokal yang sama');
    }

    public function test_staff_need_explicit_recorded_studio_permission(): void
    {
        $owner = User::factory()->owner()->withMfa()->create();
        $admin = User::factory()->admin()->withMfa()->create();
        $this->loginAs($admin)->get('/studio/assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(403);
        $this->post(route('admin.users.studio', $owner), ['days' => 3, 'reason' => 'admin self'])->assertSessionHasErrors('action');
        auth()->logout();
        $this->loginAs($owner)->post(route('admin.users.studio', $admin), ['days' => 2, 'reason' => 'uji rilis staging'])->assertSessionHasNoErrors();
        $this->assertDatabaseHas('audit_logs', ['action' => 'staff.studio_access.grant', 'target_id' => $admin->id]);
        auth()->logout();
        $this->loginAs($admin->fresh())->get('/studio/assets/index-ABC123.js')->assertOk();
        $this->travel(3)->days();
        $this->loginAs($admin->fresh())->get('/studio/assets/index-ABC123.js', ['Sec-Fetch-Mode' => 'cors'])->assertStatus(403);
    }

    public function test_installer_refuses_sourcemaps_and_public_target(): void
    {
        $src = storage_path('framework/testing/bad-src-'.getmypid());
        \Illuminate\Support\Facades\File::deleteDirectory($src);
        \Illuminate\Support\Facades\File::ensureDirectoryExists($src.'/assets');
        file_put_contents($src.'/index.html', 'x');
        file_put_contents($src.'/sw.js', "const CACHE_NAME = CACHE_PREFIX + 'v'\nconst MANIFEST = {}\n");
        file_put_contents($src.'/assets/a.js.map', '{}');
        $this->artisan('studio:install', ['source' => $src, '--target' => storage_path('framework/testing/bad-dist')])->assertFailed();
        unlink($src.'/assets/a.js.map');
        $this->artisan('studio:install', ['source' => $src, '--target' => public_path('studio')])->assertFailed();
        $this->assertDirectoryDoesNotExist(public_path('studio'));
        $this->assertDirectoryDoesNotExist(public_path('assets'));
        $this->assertFileDoesNotExist(public_path('sw.js'));
    }

    public function test_installer_refuses_tampered_build(): void
    {
        file_put_contents($this->studioDir.'/assets/index-ABC123.js', 'tampered');
        $this->loginAs($this->premium(), false, false);
        $this->withoutExceptionHandling();
        $this->expectException(\RuntimeException::class);
        $this->get('/studio/assets/index-ABC123.js');
    }
}
