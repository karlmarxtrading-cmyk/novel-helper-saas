<?php

namespace App\Accounts;

use App\Models\AccessGrant;
use App\Models\User;

/**
 * The single server-side decision for "may this account receive the Novel Helper studio?"
 * session → account status → password change → role/explicit staff permission → Premium grant → time.
 * Nothing from the browser (localStorage, cookies set by JS, buttons) is consulted.
 */
final class AccessService
{
    public function activeGrant(User $user): ?AccessGrant
    {
        return AccessGrant::query()->where('user_id', $user->id)->activeAt()->orderByDesc('ends_at')->first();
    }

    public function effectiveTier(User $user): string
    {
        return $user->isActive() && $this->activeGrant($user) ? 'premium' : 'free';
    }

    /** Latest end of all open (active or scheduled) grants: the base for renewals. */
    public function premiumEndsAt(User $user): ?\Illuminate\Support\Carbon
    {
        $max = AccessGrant::query()->where('user_id', $user->id)->open()->max('ends_at');

        return $max ? \Illuminate\Support\Carbon::parse($max) : null;
    }

    public function hasStaffStudioPermission(User $user): bool
    {
        return $user->isStaff() && $user->staff_studio_access_until !== null && $user->staff_studio_access_until->isFuture();
    }

    /** @return string|null null when access is allowed, otherwise the denial reason */
    public function studioDenial(?User $user): ?string
    {
        if (! $user) {
            return 'guest';
        }
        if (! $user->isActive()) {
            return 'suspended';
        }
        if ($user->must_change_password) {
            return 'password_change_required';
        }
        if ($this->hasStaffStudioPermission($user)) {
            return null;
        }

        return $this->activeGrant($user) ? null : 'no_premium';
    }
}
