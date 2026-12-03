<?php

namespace App\Billing;

final class Money
{
    /** Integer minor units only; never floats, never automatic FX conversion. */
    public static function format(int $minor, string $currency, int $scale, string $locale = 'id'): string
    {
        $major = intdiv($minor, 10 ** $scale);
        $fraction = $scale > 0 ? str_pad((string) ($minor % (10 ** $scale)), $scale, '0', STR_PAD_LEFT) : '';

        $decimal = $locale === 'en' ? '.' : ',';
        $group = $locale === 'en' ? ',' : '.';

        return match ($currency) {
            'IDR' => 'Rp'.number_format($major, 0, $decimal, $group).($scale ? $decimal.$fraction : '').' IDR',
            default => $currency.' '.number_format($major, 0, '.', ',').($scale && (int) $fraction !== 0 ? '.'.$fraction : ''),
        };
    }

    /** Parse a staff-entered decimal amount into minor units without floats. Returns null if invalid. */
    public static function parse(string $input, int $scale): ?int
    {
        $s = str_replace([' ', '_'], '', trim($input));
        if (! preg_match('/^\d+(?:[.,](\d+))?$/', $s, $m)) {
            return null;
        }
        [$int, $frac] = array_pad(preg_split('/[.,]/', $s), 2, '');
        if (strlen($frac) > $scale) {
            return null;
        }

        return (int) $int * (10 ** $scale) + (int) str_pad($frac, $scale, '0');
    }
}
