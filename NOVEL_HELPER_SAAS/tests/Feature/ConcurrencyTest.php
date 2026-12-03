<?php

namespace Tests\Feature;

use App\Billing\PaymentService;
use App\Models\AccessGrant;
use App\Models\AuditLog;
use App\Models\Order;
use App\Models\Settlement;
use App\Models\User;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * S11/S16/S18/S27/S28: real parallel PHP processes against one shared database.
 * Default: a SQLite FILE database (write-serialised, busy_timeout + transaction retry).
 * Set RACE_DB_CONNECTION=mysql (and DB_* env) to run the same scenarios on MySQL/InnoDB,
 * where lockForUpdate() takes row locks — that is the configuration Laravel Cloud uses.
 */
class ConcurrencyTest extends TestCase
{
    private const WORKERS = 6;

    private string $dbFile;

    private array $env;

    protected function setUp(): void
    {
        parent::setUp();
        $conn = getenv('RACE_DB_CONNECTION') ?: 'sqlite';
        if ($conn === 'sqlite') {
            $this->dbFile = storage_path('framework/testing/race-'.getmypid().'.sqlite');
            @unlink($this->dbFile);
            touch($this->dbFile);
            config(['database.connections.race' => ['driver' => 'sqlite', 'database' => $this->dbFile, 'foreign_key_constraints' => true, 'busy_timeout' => 15000, 'journal_mode' => 'wal', 'transaction_mode' => 'IMMEDIATE']]);
            $this->env = ['DB_CONNECTION' => 'sqlite', 'DB_DATABASE' => $this->dbFile, 'DB_BUSY_TIMEOUT' => '15000', 'DB_JOURNAL_MODE' => 'wal', 'DB_TRANSACTION_MODE' => 'IMMEDIATE'];
        } else {
            config(['database.connections.race' => config('database.connections.'.$conn)]);
            $this->env = ['DB_CONNECTION' => $conn];
        }
        config(['database.default' => 'race']);
        DB::purge('race');
        Artisan::call('migrate:fresh', ['--database' => 'race', '--force' => true]); // isolated race DB only
        $this->env += ['APP_ENV' => 'testing', 'APP_KEY' => config('app.key'), 'CACHE_STORE' => 'array', 'SESSION_DRIVER' => 'array', 'PAYMENTS_ENABLED' => 'true', 'PAYMENT_PROFILE' => 'SYNTHETIC_TEST', 'PREMIUM_PLAN_VERSION' => 'race-1', 'PREMIUM_DURATION_DAYS' => '30'];
        $this->enableSyntheticPayments(30);
    }

    protected function tearDown(): void
    {
        if (! isset($this->dbFile)) {
            // Shared MySQL test database: leave it empty for the RefreshDatabase tests that follow.
            Artisan::call('migrate:fresh', ['--database' => 'race', '--force' => true]);
        }
        DB::disconnect('race');
        if (isset($this->dbFile)) {
            @unlink($this->dbFile);
            @unlink($this->dbFile.'-wal');
            @unlink($this->dbFile.'-shm');
        }
        parent::tearDown();
    }

    /** @param list<array{0:string,1:array}> $jobs */
    private function race(array $jobs): array
    {
        DB::disconnect('race');
        $startAt = microtime(true) + 2.5;
        $procs = [];
        foreach ($jobs as $i => [$action, $args]) {
            $cmd = [PHP_BINARY, base_path('tests/Concurrency/worker.php'), (string) $startAt, $action, json_encode($args)];
            $procs[$i] = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes[$i], base_path(), array_merge(getenv(), $this->env));
        }
        $out = [];
        foreach ($procs as $i => $p) {
            $stdout = stream_get_contents($pipes[$i][1]);
            $stderr = stream_get_contents($pipes[$i][2]);
            proc_close($p);
            $out[$i] = json_decode($stdout, true) ?? ['ok' => false, 'error' => 'no json: '.$stdout.$stderr];
        }
        DB::reconnect('race');

        return $out;
    }

    private function errors(array $out): array
    {
        return array_values(array_filter($out, fn ($r) => isset($r['error'])));
    }

    public function test_parallel_approvals_of_one_order_create_exactly_one_settlement_and_grant(): void
    {
        $admins = User::factory()->count(3)->admin()->create();
        $u = User::factory()->create();
        $o = app(PaymentService::class)->createOrder($u, 'test-bank-idr', str_repeat('r', 32));
        $jobs = [];
        for ($i = 0; $i < self::WORKERS; $i++) {
            $jobs[] = ['approve', ['actor' => $admins[$i % 3]->id, 'order' => $o->id, 'settlement' => ['bank_reference' => 'RACE-'.($i % 2), 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->subMinute()->toDateTimeString(), 'account_checked' => true]]];
        }
        $out = $this->race($jobs);
        $this->assertSame([], $this->errors($out), json_encode($out));
        $this->assertSame(1, collect($out)->where('result', 'changed')->count(), json_encode($out));
        $this->assertSame(1, Settlement::count());
        $this->assertSame(1, AccessGrant::count());
        $this->assertSame(Order::APPROVED, $o->fresh()->status);
        $this->assertSame(1, AuditLog::where('action', 'payment.approve')->count());
    }

    public function test_one_bank_reference_cannot_pay_two_orders_in_parallel(): void
    {
        $admin = User::factory()->admin()->create();
        $orders = [];
        for ($i = 0; $i < self::WORKERS; $i++) {
            $orders[] = app(PaymentService::class)->createOrder(User::factory()->create(), 'test-bank-idr', str_repeat((string) $i, 32));
        }
        $out = $this->race(array_map(fn ($o) => ['approve', ['actor' => $admin->id, 'order' => $o->id, 'settlement' => ['bank_reference' => 'SAME-TRANSFER', 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->subMinute()->toDateTimeString(), 'account_checked' => true]]], $orders));
        $this->assertSame([], $this->errors($out), json_encode($out));
        $this->assertSame(1, collect($out)->where('result', 'changed')->count(), json_encode($out));
        $this->assertSame(self::WORKERS - 1, collect($out)->where('denied', 'settlement_already_used')->count(), json_encode($out));
        $this->assertSame(1, Settlement::count());
        $this->assertSame(1, AccessGrant::count());
    }

    public function test_parallel_suspends_are_idempotent(): void
    {
        $admins = User::factory()->count(2)->admin()->create();
        $u = User::factory()->create();
        AccessGrant::create(['user_id' => $u->id, 'source' => 'owner_grant', 'starts_at' => now()->subDay(), 'ends_at' => now()->addDays(9), 'status' => 'granted']);
        $out = $this->race(array_map(fn ($i) => ['suspend', ['actor' => $admins[$i % 2]->id, 'target' => $u->id]], range(0, self::WORKERS - 1)));
        $this->assertSame([], $this->errors($out), json_encode($out));
        $this->assertSame(1, collect($out)->where('result', 'changed')->count());
        $this->assertSame(1, AuditLog::where('action', 'user.suspend')->count());
        $this->assertSame('suspended', $u->fresh()->status);
        $this->assertSame(0, AccessGrant::where('status', 'granted')->count());
    }

    public function test_two_owners_suspending_each_other_never_leave_zero_active_owners(): void
    {
        [$a, $b] = User::factory()->count(2)->owner()->create();
        $out = $this->race([['suspend', ['actor' => $a->id, 'target' => $b->id]], ['suspend', ['actor' => $b->id, 'target' => $a->id]], ['role', ['actor' => $a->id, 'target' => $b->id, 'role' => 'user']], ['role', ['actor' => $b->id, 'target' => $a->id, 'role' => 'user']]]);
        $this->assertSame([], $this->errors($out), json_encode($out));
        $this->assertGreaterThanOrEqual(1, User::where('role', 'owner')->where('status', 'active')->count(), json_encode($out));
    }

    public function test_parallel_hard_deletes_delete_once(): void
    {
        $owner = User::factory()->owner()->create();
        $admin = User::factory()->admin()->create();
        $u = User::factory()->create();
        $out = $this->race(array_map(fn ($i) => ['delete', ['actor' => $i % 2 ? $owner->id : $admin->id, 'target' => $u->id, 'email' => $u->email]], range(0, 3)));
        $this->assertSame([], $this->errors($out), json_encode($out));
        $this->assertSame(1, collect($out)->where('result', 'changed')->count(), json_encode($out));
        $this->assertSame(3, collect($out)->where('denied', 'already_deleted')->count(), json_encode($out));
        $this->assertSame(1, AuditLog::where('action', 'user.hard_delete')->count());
        $this->assertNull(User::find($u->id));
    }

    public function test_approval_racing_a_suspend_never_leaves_a_suspended_premium(): void
    {
        $admin = User::factory()->admin()->create();
        $admin2 = User::factory()->admin()->create();
        $u = User::factory()->create();
        $o = app(PaymentService::class)->createOrder($u, 'test-bank-idr', str_repeat('q', 32));
        $out = $this->race([
            ['approve', ['actor' => $admin->id, 'order' => $o->id, 'settlement' => ['bank_reference' => 'RACE-S', 'amount' => '1000', 'currency' => 'IDR', 'received_at' => now()->subMinute()->toDateTimeString(), 'account_checked' => true]]],
            ['suspend', ['actor' => $admin2->id, 'target' => $u->id]],
        ]);
        $this->assertSame([], $this->errors($out), json_encode($out));
        $this->assertSame('suspended', $u->fresh()->status);
        $this->assertSame(0, AccessGrant::where('user_id', $u->id)->where('status', 'granted')->count(), json_encode($out));
    }
}
