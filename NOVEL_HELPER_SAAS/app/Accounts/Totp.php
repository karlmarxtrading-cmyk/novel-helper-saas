<?php

namespace App\Accounts;

use App\Models\User;
use PragmaRX\Google2FA\Google2FA;

/** RFC 6238 TOTP for staff MFA, with replay protection per accepted time step. */
final class Totp
{
    public function __construct(private Google2FA $g2fa = new Google2FA) {}

    public function generateSecret(): string
    {
        return $this->g2fa->generateSecretKey(32);
    }

    public function uri(User $user, string $secret): string
    {
        return $this->g2fa->getQRCodeUrl(config('novel_helper.product_name'), $user->email, $secret);
    }

    /** Verifies against a secret (enrolment) without replay tracking. */
    public function verifySecret(string $secret, string $code): bool
    {
        $code = preg_replace('/\s+/', '', $code);

        return (bool) preg_match('/^\d{6}$/', $code) && $this->g2fa->verifyKey($secret, $code, 1);
    }

    /** Verifies a code for an enrolled user and refuses a code whose time step was already used. */
    public function verifyUser(User $user, string $code): bool
    {
        if (! $user->hasMfa()) {
            return false;
        }
        $code = preg_replace('/\s+/', '', $code);
        if (! preg_match('/^\d{6}$/', $code)) {
            return false;
        }
        $step = $this->g2fa->verifyKeyNewer($user->mfa_secret, $code, (int) $user->mfa_last_timestep, 1);
        if ($step === false) {
            return false;
        }
        $user->forceFill(['mfa_last_timestep' => is_int($step) ? $step : $this->g2fa->getTimestamp()])->save();

        return true;
    }
}
