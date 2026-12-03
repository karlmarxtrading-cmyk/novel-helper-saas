<?php

namespace App\Accounts;

use App\Models\AccessGrant;
use App\Models\Order;
use App\Models\User;
use App\Support\Email;
use App\Support\Pseudonym;
use Illuminate\Database\QueryException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Every staff action on accounts goes through here. Permissions are re-checked
 * INSIDE the transaction on freshly locked rows (dynanca_saas §3.1): hiding a
 * button is never the control.
 */
final class AccountService
{
    public function __construct(private AuditLogger $audit, private AccessService $access) {}

    // ---------------------------------------------------------------- permission matrix

    /** Throws ActionDenied unless $actor may perform $action on $target (both freshly loaded). */
    public function authorize(User $actor, string $action, ?User $target = null, ?string $role = null): void
    {
        if (! $actor->isStaff() || ! $actor->isActive()) {
            throw new ActionDenied('not_staff');
        }
        $ownerOnly = ['change_role', 'revoke_premium', 'grant_premium', 'staff_studio_access'];
        if (in_array($action, $ownerOnly, true) && ! $actor->isOwner()) {
            throw new ActionDenied('owner_only');
        }
        if ($action === 'create') {
            if (! in_array($role, User::ROLES, true)) {
                throw new ActionDenied('invalid_role');
            }
            if ($role !== User::ROLE_USER && ! $actor->isOwner()) {
                throw new ActionDenied('owner_only');
            }

            return;
        }
        if (! $target) {
            throw new ActionDenied('target_missing');
        }
        $self = $actor->id === $target->id;
        if ($self && in_array($action, ['suspend', 'unsuspend', 'hard_delete', 'change_role', 'reset_password', 'grant_premium', 'revoke_premium'], true)) {
            throw new ActionDenied('self_action');
        }
        if ($action === 'staff_studio_access' && ! $target->isStaff()) {
            throw new ActionDenied('target_not_staff');
        }
        // Admin manages regular Users only; staff accounts are Owner territory.
        if ($target->isStaff() && ! $actor->isOwner()) {
            throw new ActionDenied('owner_only');
        }
        if ($action === 'change_role' && ! in_array($role, User::ROLES, true)) {
            throw new ActionDenied('invalid_role');
        }
    }

    // ---------------------------------------------------------------- locking helpers

    /** @return array{0: User, 1: ?User} locked in id order to avoid deadlocks */
    private function lockPair(int $actorId, ?int $targetId): array
    {
        $ids = array_values(array_unique(array_filter([$actorId, $targetId])));
        $rows = User::query()->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        $actor = $rows->get($actorId) ?? throw new ActionDenied('not_staff');

        return [$actor, $targetId ? $rows->get($targetId) : null];
    }

    private function lockActiveOwners(): Collection
    {
        return User::query()->where('role', User::ROLE_OWNER)->where('status', User::STATUS_ACTIVE)->orderBy('id')->lockForUpdate()->get();
    }

    /** Refuses anything that would leave zero active Owners. */
    private function guardLastOwner(User $target): void
    {
        if ($target->isOwner() && $target->isActive() && $this->lockActiveOwners()->count() <= 1) {
            throw new ActionDenied('last_owner');
        }
    }

    private function endSessions(User $user): int
    {
        return DB::table('sessions')->where('user_id', $user->id)->delete();
    }

    /** @return list<int> ids of revoked grants */
    private function revokeOpenGrants(User $target, User $actor, string $reason): array
    {
        $grants = AccessGrant::query()->where('user_id', $target->id)->open()->lockForUpdate()->get();
        foreach ($grants as $g) {
            $g->forceFill(['status' => AccessGrant::REVOKED, 'revoked_at' => now(), 'revoked_by' => $actor->id, 'revoke_reason' => $reason])->save();
        }

        return $grants->pluck('id')->all();
    }

    private function tx(callable $fn): mixed
    {
        return DB::transaction($fn, 3); // retried on deadlock
    }

    // ---------------------------------------------------------------- actions

    /** @return array{user: User, temporary_password: string} */
    public function create(User $actor, string $email, string $name, string $role): array
    {
        $email = Email::normalize($email);
        $temp = TemporaryPassword::generate();

        try {
            return $this->tx(function () use ($actor, $email, $name, $role, $temp) {
                [$actor] = $this->lockPair($actor->id, null);
                $this->authorize($actor, 'create', null, $role);
                if (User::query()->where('email', $email)->exists()) {
                    throw new ActionDenied('email_taken');
                }
                $user = new User(['name' => $name, 'email' => $email, 'password' => $temp]);
                $user->role = $role;
                $user->status = User::STATUS_ACTIVE;
                $user->must_change_password = true;
                $user->save();
                $this->audit->record($actor, 'user.create', $user, null, ['role' => $role]);

                return ['user' => $user, 'temporary_password' => $temp];
            });
        } catch (QueryException $e) {
            if (str_contains($e->getMessage(), 'Duplicate') || str_contains($e->getMessage(), 'UNIQUE')) {
                throw new ActionDenied('email_taken');
            }
            throw $e;
        }
    }

    public function resetPassword(User $actor, int $targetId): string
    {
        $temp = TemporaryPassword::generate();

        return $this->tx(function () use ($actor, $targetId, $temp) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'reset_password', $target);
            $target->password = $temp;
            $target->must_change_password = true;
            $target->rotateSecurityStamp();
            $target->save();
            $ended = $this->endSessions($target);
            DB::table('password_reset_tokens')->where('email', $target->email)->delete();
            $this->audit->record($actor, 'user.reset_password', $target, null, ['sessions_ended' => $ended]);

            return $temp;
        });
    }

    /** Suspend = status suspended + revoke ALL open Premium grants + effective Free + end sessions (§3.3). */
    public function suspend(User $actor, int $targetId, string $reason): array
    {
        $this->requireReason($reason);

        return $this->tx(function () use ($actor, $targetId, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'suspend', $target);
            if ($target->status === User::STATUS_SUSPENDED) {
                return ['changed' => false, 'revoked_grants' => []];
            }
            $this->guardLastOwner($target);
            $revoked = $this->revokeOpenGrants($target, $actor, 'suspend: '.$reason);
            $target->status = User::STATUS_SUSPENDED;
            $target->suspended_at = now();
            $target->rotateSecurityStamp();
            $target->save();
            $ended = $this->endSessions($target);
            $this->audit->record($actor, 'user.suspend', $target, $reason, [
                'revoked_grant_ids' => $revoked,
                'effective_tier' => 'free',
                'sessions_ended' => $ended,
            ]);

            return ['changed' => true, 'revoked_grants' => $revoked];
        });
    }

    /** Unsuspend = active again, but STILL Free. Old grants stay revoked. */
    public function unsuspend(User $actor, int $targetId, string $reason): array
    {
        $this->requireReason($reason);

        return $this->tx(function () use ($actor, $targetId, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'unsuspend', $target);
            if ($target->status === User::STATUS_ACTIVE) {
                return ['changed' => false];
            }
            $target->status = User::STATUS_ACTIVE;
            $target->suspended_at = null;
            $target->rotateSecurityStamp();
            $target->save();
            $this->audit->record($actor, 'user.unsuspend', $target, $reason, ['effective_tier' => $this->access->effectiveTier($target)]);

            return ['changed' => true];
        });
    }

    public function changeRole(User $actor, int $targetId, string $role, string $reason): array
    {
        $this->requireReason($reason);

        return $this->tx(function () use ($actor, $targetId, $role, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'change_role', $target, $role);
            if ($target->role === $role) {
                return ['changed' => false];
            }
            if ($target->isOwner() && $role !== User::ROLE_OWNER) {
                $this->guardLastOwner($target);
            }
            $old = $target->role;
            $target->role = $role;
            if ($role === User::ROLE_USER) {
                $target->staff_studio_access_until = null;
            }
            $target->rotateSecurityStamp();
            $target->save();
            $ended = $this->endSessions($target);
            $this->audit->record($actor, 'user.change_role', $target, $reason, ['from' => $old, 'to' => $role, 'sessions_ended' => $ended]);

            return ['changed' => true];
        });
    }

    /** Owner-only separate revoke (not a suspend). Ledger rows stay; only status changes. */
    public function revokePremium(User $actor, int $targetId, string $reason): array
    {
        $this->requireReason($reason);

        return $this->tx(function () use ($actor, $targetId, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'revoke_premium', $target);
            $revoked = $this->revokeOpenGrants($target, $actor, $reason);
            if ($revoked) {
                $this->audit->record($actor, 'premium.revoke', $target, $reason, ['revoked_grant_ids' => $revoked]);
            }

            return ['changed' => $revoked !== [], 'revoked_grants' => $revoked];
        });
    }

    /**
     * Owner's explicit, recorded decision to give Premium without a payment
     * (e.g. compensation after unsuspend). Creates NO order and NO settlement.
     */
    public function grantPremium(User $actor, int $targetId, int $days, string $reason): AccessGrant
    {
        $this->requireReason($reason);
        if ($days < 1 || $days > 3660) {
            throw new ActionDenied('invalid_duration');
        }

        return $this->tx(function () use ($actor, $targetId, $days, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'grant_premium', $target);
            if (! $target->isActive()) {
                throw new ActionDenied('target_suspended');
            }
            AccessGrant::query()->where('user_id', $target->id)->open()->lockForUpdate()->get();
            $start = $this->access->premiumEndsAt($target);
            $start = $start && $start->isFuture() ? $start : now();
            $grant = AccessGrant::create([
                'user_id' => $target->id,
                'source' => AccessGrant::SOURCE_OWNER,
                'starts_at' => $start,
                'ends_at' => $start->copy()->addDays($days),
                'status' => AccessGrant::GRANTED,
                'granted_by' => $actor->id,
                'grant_reason' => $reason,
            ]);
            $this->audit->record($actor, 'premium.owner_grant', $target, $reason, ['grant_id' => $grant->id, 'days' => $days, 'starts_at' => $grant->starts_at->toIso8601String(), 'ends_at' => $grant->ends_at->toIso8601String()]);

            return $grant;
        });
    }

    /** Explicit, recorded, time-limited studio permission for a staff account (0 days = remove). */
    public function setStaffStudioAccess(User $actor, int $targetId, int $days, string $reason): void
    {
        $this->requireReason($reason);
        if ($days < 0 || $days > 30) {
            throw new ActionDenied('invalid_duration');
        }
        $this->tx(function () use ($actor, $targetId, $days, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('target_missing');
            $this->authorize($actor, 'staff_studio_access', $target);
            $target->staff_studio_access_until = $days ? now()->addDays($days) : null;
            $target->save();
            $this->audit->record($actor, $days ? 'staff.studio_access.grant' : 'staff.studio_access.remove', $target, $reason, ['days' => $days]);
        });
    }

    /**
     * Hard delete (§3.4): typed email + reason (+ re-auth/MFA checked by the controller).
     * Deletes the account, its sessions and reset tokens; keeps orders, settlements,
     * grants and audit rows with the identity replaced by a pseudonym.
     * Cannot reach IndexedDB or .novelproject files on the user's devices.
     */
    public function hardDelete(User $actor, int $targetId, string $typedEmail, string $reason): array
    {
        $this->requireReason($reason);

        return $this->tx(function () use ($actor, $targetId, $typedEmail, $reason) {
            [$actor, $target] = $this->lockPair($actor->id, $targetId);
            $target ?? throw new ActionDenied('already_deleted');
            $this->authorize($actor, 'hard_delete', $target);
            if (! hash_equals($target->email, Email::normalize($typedEmail))) {
                throw new ActionDenied('typed_email_mismatch');
            }
            $this->guardLastOwner($target);
            $ref = Pseudonym::forEmail($target->email);
            $revoked = $this->revokeOpenGrants($target, $actor, 'hard delete');
            $grants = AccessGrant::query()->where('user_id', $target->id)->update(['user_id' => null, 'subject_ref' => $ref]);
            $orders = Order::query()->where('user_id', $target->id)->update(['user_id' => null, 'customer_ref' => $ref]);
            $sessions = $this->endSessions($target);
            DB::table('password_reset_tokens')->where('email', $target->email)->delete();
            $this->audit->record($actor, 'user.hard_delete', null, $reason, [
                'role' => $target->role,
                'retained_orders' => $orders,
                'retained_grants' => $grants,
                'revoked_grant_ids' => $revoked,
                'sessions_ended' => $sessions,
            ], $target->id, $ref);
            $target->delete();

            return ['deleted' => true, 'ref' => $ref];
        });
    }

    private function requireReason(string $reason): void
    {
        if (mb_strlen(trim($reason)) < 5) {
            throw new ActionDenied('reason_required');
        }
    }
}
