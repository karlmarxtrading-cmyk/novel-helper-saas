<?php

namespace App\Billing;

use App\Models\User;

/**
 * Reads the payment profile and plan from config and decides whether checkout may open.
 * The flag `payments_enabled` is real and defaults to false; production adds extra locks.
 */
final class PaymentConfig
{
    public function profileName(): string
    {
        return (string) config('novel_helper.payment_profile', 'NONE');
    }

    public function profile(): array
    {
        return config('novel_helper.profiles.'.$this->profileName()) ?? ['synthetic' => false, 'methods' => [], 'support' => []];
    }

    /** @return array<string, array> */
    public function methods(): array
    {
        return $this->profile()['methods'] ?? [];
    }

    public function method(string $code): ?array
    {
        return $this->methods()[$code] ?? null;
    }

    public function supportContacts(): array
    {
        return $this->profile()['support'] ?? [];
    }

    public function plan(): array
    {
        return config('novel_helper.plan');
    }

    public function isSynthetic(): bool
    {
        return (bool) ($this->profile()['synthetic'] ?? false);
    }

    public function isStagingPreview(): bool
    {
        return app()->environment('staging') && $this->profileName() === 'DYNANCA_CANON';
    }

    /**
     * Every reason checkout is closed. Empty array = customers may create orders.
     * @return list<string>
     */
    public function checkoutBlockers(?User $buyer = null): array
    {
        $reasons = [];
        $trial = StagingTrial::enabled($buyer, 'buyer');
        $enabled = StagingTrial::isolated($buyer) ? $trial : config('novel_helper.payments_enabled');
        if (! $enabled) {
            $reasons[] = 'payments_disabled';
        }
        if (! config('novel_helper.profiles.'.$this->profileName()) || $this->methods() === []) {
            $reasons[] = 'no_payment_profile';
        }
        if (($this->plan()['duration_days'] ?? null) === null) {
            $reasons[] = 'duration_not_decided';
        }
        if (! $trial && ($this->plan()['version'] ?? 'UNSET') === 'UNSET') {
            $reasons[] = 'plan_version_unset';
        }
        if (app()->isProduction()) {
            if ($this->isSynthetic()) {
                $reasons[] = 'synthetic_profile_in_production';
            }
            if (blank(config('novel_helper.payments_owner_approval_ref'))) {
                $reasons[] = 'owner_approval_missing';
            }
            if (config('novel_helper.policy_version') === 'UNSET') {
                $reasons[] = 'policy_version_unset';
            }
        }

        return $reasons;
    }

    public function checkoutOpen(?User $buyer = null): bool
    {
        return $this->checkoutBlockers($buyer) === [];
    }
}
