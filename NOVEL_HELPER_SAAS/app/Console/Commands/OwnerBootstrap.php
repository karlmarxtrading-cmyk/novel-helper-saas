<?php

namespace App\Console\Commands;

use App\Accounts\AuditLogger;
use App\Accounts\TemporaryPassword;
use App\Models\User;
use App\Support\Email;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Trusted server-side creation of the FIRST Owner (dynanca_saas §3).
 * Works only while no Owner exists; public registration can never create staff.
 * Run from the Laravel Cloud command runner of the right environment.
 */
class OwnerBootstrap extends Command
{
    protected $signature = 'owner:bootstrap {email} {--name=Owner}';

    protected $description = 'Create the first Owner account with a one-time temporary password (only if no Owner exists)';

    public function handle(AuditLogger $audit): int
    {
        $email = Email::normalize($this->argument('email'));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $this->error('Invalid email.');

            return self::FAILURE;
        }
        $temp = TemporaryPassword::generate(20);

        $result = DB::transaction(function () use ($email, $temp, $audit) {
            if (User::query()->where('role', User::ROLE_OWNER)->lockForUpdate()->exists()) {
                return 'owner_exists';
            }
            $existing = User::query()->where('email', $email)->lockForUpdate()->first();
            $user = $existing ?? new User(['name' => (string) $this->option('name'), 'email' => $email]);
            $user->password = $temp;
            $user->role = User::ROLE_OWNER;
            $user->status = User::STATUS_ACTIVE;
            $user->must_change_password = true;
            $user->rotateSecurityStamp();
            $user->save();
            DB::table('sessions')->where('user_id', $user->id)->delete();
            $audit->record(null, 'owner.bootstrap', $user, 'First Owner created by trusted server command', ['promoted_existing' => (bool) $existing]);

            return 'ok';
        });

        if ($result === 'owner_exists') {
            $this->error('An Owner already exists. Additional Owners are created by an Owner in /admin.');

            return self::FAILURE;
        }
        $this->warn('Temporary password (shown ONCE, store it in a password manager, it must be changed at first login):');
        $this->line($temp);
        $this->info('Next: sign in at /login, change the password, then enrol MFA at /mfa/setup before using /admin.');

        return self::SUCCESS;
    }
}
