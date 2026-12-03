<?php

namespace App\Support;

final class Email
{
    /** One canonical form for uniqueness checks and typed-email confirmation. */
    public static function normalize(?string $email): string
    {
        return mb_strtolower(trim((string) $email));
    }
}
