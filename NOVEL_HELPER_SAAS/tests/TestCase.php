<?php

namespace Tests;

use App\Models\User;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use PragmaRX\Google2FA\Google2FA;

abstract class TestCase extends BaseTestCase
{
    public const MFA_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

    /** Log in exactly like the real login does (session stamp), optionally with MFA + reauth passed. */
    protected function loginAs(User $user, bool $mfa = true, bool $reauth = true): static
    {
        $this->actingAs($user);
        $session = ['security_stamp' => $user->security_stamp];
        if ($mfa) {
            $session['mfa_passed_at'] = time();
        }
        if ($reauth) {
            $session['reauth_at'] = time();
        }

        return $this->withSession($session);
    }

    protected function totp(string $secret = self::MFA_SECRET, int $offsetSteps = 0): string
    {
        $g = new Google2FA;

        return $g->oathTotp($secret, $g->getTimestamp() + $offsetSteps);
    }

    /** Synthetic, clearly labelled business config so checkout can be exercised in tests. */
    protected function enableSyntheticPayments(int $days = 30): void
    {
        config([
            'novel_helper.payments_enabled' => true,
            'novel_helper.payment_profile' => 'SYNTHETIC_TEST',
            'novel_helper.plan.version' => 'test-1',
            'novel_helper.plan.duration_days' => $days, // TEST FIXTURE, not a business decision
        ]);
    }

    protected function enableCanonPaymentsForTest(int $days = 30): void
    {
        config([
            'novel_helper.payments_enabled' => true,
            'novel_helper.payment_profile' => 'DYNANCA_CANON',
            'novel_helper.plan.version' => 'test-1',
            'novel_helper.plan.duration_days' => $days, // TEST FIXTURE, not a business decision
        ]);
    }
}
