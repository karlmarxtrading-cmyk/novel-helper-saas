<?php

/**
 * One concurrent actor for ConcurrencyTest. Boots the real app against the shared
 * race database, waits for a common start instant, runs one service call, prints JSON.
 * Usage: php tests/Concurrency/worker.php <startAtMicro> <action> <json-args>
 */

use App\Accounts\AccountService;
use App\Accounts\ActionDenied;
use App\Billing\PaymentService;
use App\Models\User;

require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

[$_, $startAt, $action, $json] = $argv;
$args = json_decode($json, true);
$actor = User::findOrFail($args['actor']);
while (microtime(true) < (float) $startAt) {
    usleep(500);
}
$run = fn () => match ($action) {
    'manual' => app(PaymentService::class)->approveManual($actor, $args['order'])['changed'] ? 'changed' : 'noop',
    'approve' => app(PaymentService::class)->approve($actor, $args['order'], $args['settlement'])['changed'] ? 'changed' : 'noop',
    'suspend' => app(AccountService::class)->suspend($actor, $args['target'], 'concurrency test')['changed'] ? 'changed' : 'noop',
    'delete' => app(AccountService::class)->hardDelete($actor, $args['target'], $args['email'], 'concurrency test')['deleted'] ? 'changed' : 'noop',
    'role' => app(AccountService::class)->changeRole($actor, $args['target'], $args['role'], 'concurrency test')['changed'] ? 'changed' : 'noop',
};
try {
    // SQLite on PHP < 8.4 cannot BEGIN IMMEDIATE, so a writer that loses the write lock gets
    // SQLITE_BUSY at once. Each retry is a whole new transaction that re-reads current state,
    // i.e. the same as running after the winner. MySQL/InnoDB takes real row locks instead.
    for ($attempt = 1; ; $attempt++) {
        try {
            $result = $run();
            break;
        } catch (Illuminate\Database\QueryException $e) {
            if ($attempt >= 200 || ! str_contains($e->getMessage(), 'database is locked')) {
                throw $e;
            }
            usleep(random_int(5000, 40000));
        }
    }
    echo json_encode(['ok' => true, 'result' => $result]);
} catch (ActionDenied $e) {
    echo json_encode(['ok' => false, 'denied' => $e->reason]);
} catch (Throwable $e) {
    echo json_encode(['ok' => false, 'error' => get_class($e).': '.substr(preg_replace('~(Connection: .*?, Database: .*?)~', '', $e->getMessage()), 0, 400)]);
}
