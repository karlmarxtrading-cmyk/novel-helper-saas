<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/** Premium entitlement period. Active iff status=granted and starts_at <= now(server, UTC) < ends_at. */
class AccessGrant extends Model
{
    public const GRANTED = 'granted';
    public const REVOKED = 'revoked';

    public const SOURCE_ORDER = 'order';
    public const SOURCE_OWNER = 'owner_grant';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'starts_at' => 'datetime',
            'ends_at' => 'datetime',
            'revoked_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    public function scopeActiveAt(Builder $q, ?Carbon $at = null): Builder
    {
        $at ??= now();

        return $q->where('status', self::GRANTED)->where('starts_at', '<=', $at)->where('ends_at', '>', $at);
    }

    /** Active now or scheduled to start later — everything a Suspend must revoke. */
    public function scopeOpen(Builder $q, ?Carbon $at = null): Builder
    {
        return $q->where('status', self::GRANTED)->where('ends_at', '>', $at ?? now());
    }

    public function displayStatus(?Carbon $at = null): string
    {
        $at ??= now();
        if ($this->status === self::REVOKED) {
            return 'revoked';
        }
        if ($this->ends_at <= $at) {
            return 'expired';
        }

        return $this->starts_at > $at ? 'scheduled' : 'granted';
    }
}
