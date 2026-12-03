<?php

namespace App\Support;

final class Pseudonym
{
    /**
     * Stable, non-reversible reference for retained financial/audit rows after a
     * hard delete. HMAC keyed by APP_KEY: the same email maps to the same ref in
     * one environment, but the ref does not reveal the email.
     */
    public static function forEmail(string $email): string
    {
        return 'subj_'.substr(hash_hmac('sha256', Email::normalize($email), (string) config('app.key')), 0, 40);
    }
}
