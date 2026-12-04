<?php

namespace App\Billing;

use App\Models\User;
use Illuminate\Support\Facades\Cache;

/** Grants are issued privately for a particular persisted account and expire in the cache. */
final class StagingTrial
{
    public const PROFILE = 'STAGING_QA';

    public static function isolated(?User $user): bool
    {
        return app()->environment('staging') && $user?->exists
            && str_ends_with($user->email, '@qa.novel-helper.invalid');
    }

    public static function enabled(?User $user, string $purpose): bool
    {
        if (! self::isolated($user) || ! $user->isActive()) {
            return false;
        }
        $grant = Cache::get('novel-helper:manual-trial:'.$user->id);
        return is_array($grant) && ($grant['purpose'] ?? null) === $purpose
            && ($grant['PAYMENTS_ENABLED'] ?? false) === true
            && ($grant['email'] ?? null) === $user->email;
    }

    public static function mailSandbox(User $user): bool
    {
        $mailFixture = app()->environment('staging') && $user->exists && str_ends_with($user->email, '@writer-test.invalid');

        return (self::isolated($user) || $mailFixture) && Cache::get('novel-helper:mail-trial:'.hash('sha256', $user->email)) === true;
    }

    public static function methods(): array
    {
        $methods = [];
        foreach (config('novel_helper.profiles.DYNANCA_CANON.methods') as $code => $price) {
            $methods['qa-'.$code] = [
                'label' => 'Simulasi · '.$price['label'], 'bank_name' => 'SIMULATED BANK',
                'recipient_name' => 'NOVEL HELPER QA', 'account_number' => 'NO-TRANSFER-'.strtoupper($code),
                'amount_minor' => $price['amount_minor'], 'currency' => $price['currency'],
                'currency_scale' => $price['currency_scale'],
            ];
        }
        return $methods;
    }
}
