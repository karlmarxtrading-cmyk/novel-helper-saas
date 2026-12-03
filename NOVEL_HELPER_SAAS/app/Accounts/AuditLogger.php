<?php

namespace App\Accounts;

use App\Models\AuditLog;
use App\Models\User;
use App\Support\Pseudonym;

final class AuditLogger
{
    /** Never pass passwords, tokens, TOTP codes, e-mail bodies or manuscript content in $meta. */
    public function record(?User $actor, string $action, ?User $target = null, ?string $reason = null, array $meta = [], ?int $targetId = null, ?string $targetRef = null): AuditLog
    {
        return AuditLog::create([
            'actor_id' => $actor?->id,
            'actor_ref' => $actor ? Pseudonym::forEmail($actor->email) : 'system',
            'action' => $action,
            'target_id' => $target?->id ?? $targetId,
            'target_ref' => $target ? Pseudonym::forEmail($target->email) : $targetRef,
            'reason' => $reason,
            'meta' => $meta ?: null,
            'ip_address' => app()->runningInConsole() ? null : request()->ip(),
        ]);
    }
}
