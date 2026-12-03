<?php

namespace App\Accounts;

final class TemporaryPassword
{
    /** Random, unambiguous characters. Shown once to staff; only its hash is stored. */
    public static function generate(?int $length = null): string
    {
        $length ??= (int) config('novel_helper.security.temporary_password_length', 16);
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
        $out = '';
        for ($i = 0; $i < $length; $i++) {
            $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        }

        return $out;
    }
}
