<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Order extends Model
{
    public const AWAITING = 'awaiting_transfer';
    public const PENDING = 'pending_verification';
    public const CLARIFICATION = 'clarification';
    public const APPROVED = 'approved';
    public const REJECTED = 'rejected';
    public const CANCELLED = 'cancelled';

    public const MANUAL_APPROVAL = 'manual_staff_attestation';
    public const BANK_SETTLEMENT = 'bank_settlement_verified';

    public function canApproveManually(): bool
    {
        return $this->claimed_at !== null && in_array($this->status, [self::PENDING, self::CLARIFICATION], true);
    }

    /** States in which an order is still open (one open order per customer). */
    public const OPEN = [self::AWAITING, self::PENDING, self::CLARIFICATION];

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'snapshot' => 'array',
            'claimed_at' => 'datetime',
            'decided_at' => 'datetime',
            'amount_minor' => 'integer',
            'currency_scale' => 'integer',
            'duration_days' => 'integer',
        ];
    }

    public function getRouteKeyName(): string
    {
        return 'public_id';
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function settlement(): HasOne
    {
        return $this->hasOne(Settlement::class);
    }

    public function grant(): HasOne
    {
        return $this->hasOne(AccessGrant::class);
    }

    public function isOpen(): bool
    {
        return in_array($this->status, self::OPEN, true);
    }

    public function scopeForReview($query, User $actor)
    {
        if (\App\Billing\StagingTrial::isolated($actor)) {
            return $query->where('payment_profile', \App\Billing\StagingTrial::PROFILE);
        }

        return $query;
    }

    public function whatsappUrl(array $contact): string
    {
        $text = __('business.message', [
            'reference' => $this->public_id,
            'method' => $this->bank_name.' — '.$this->recipient_name,
            'amount' => $this->formattedAmount(),
        ]);

        return $contact['url'].'?'.http_build_query(['text' => $text], '', '&', PHP_QUERY_RFC3986);
    }

    public function formattedAmount(): string
    {
        return \App\Billing\Money::format($this->amount_minor, $this->currency, $this->currency_scale, app()->getLocale());
    }
}
