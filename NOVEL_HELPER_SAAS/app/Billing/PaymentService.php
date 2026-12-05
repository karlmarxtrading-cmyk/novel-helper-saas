<?php

namespace App\Billing;

use App\Accounts\ActionDenied;
use App\Accounts\AuditLogger;
use App\Models\AccessGrant;
use App\Models\Order;
use App\Models\Settlement;
use App\Models\User;
use App\Support\Pseudonym;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Manual bank transfer (dynanca_saas §4). "I have paid" only moves an order to
 * pending verification. Staff may record a manual decision or a matched bank settlement.
 */
final class PaymentService
{
    public function __construct(private PaymentConfig $config, private AuditLogger $audit) {}

    public function createOrder(User $user, string $methodCode, string $idempotencyKey): Order
    {
        if (! $this->config->checkoutOpen($user)) {
            throw new ActionDenied('checkout_closed');
        }
        if (! $user->isActive()) {
            throw new ActionDenied('target_suspended');
        }
        if (! $user->hasVerifiedEmail()) {
            throw new ActionDenied('email_not_verified');
        }
        $trial = StagingTrial::enabled($user, 'buyer');
        $methods = $trial ? StagingTrial::methods() : $this->config->methods();
        $method = $methods[$methodCode] ?? throw new ActionDenied('invalid_method');
        $profile = $trial ? StagingTrial::PROFILE : $this->config->profileName();
        $plan = $this->config->plan();
        if ($trial) {
            $plan['version'] = 'trial-180-v1';
        }
        if (! preg_match('/^[A-Za-z0-9_-]{16,64}$/', $idempotencyKey)) {
            throw new ActionDenied('invalid_request');
        }

        try {
            return DB::transaction(function () use ($user, $methodCode, $method, $plan, $idempotencyKey, $trial, $profile) {
                $locked = User::query()->whereKey($user->id)->lockForUpdate()->first();
                if (! $locked || ! $locked->isActive() || ! $locked->hasVerifiedEmail() || ! $this->config->checkoutOpen($locked)) {
                    throw new ActionDenied('checkout_closed');
                }
                $replay = Order::query()->where('user_id', $user->id)->where('idempotency_key', $idempotencyKey)->first();
                if ($replay) {
                    return $replay;
                }
                $open = Order::query()->where('user_id', $user->id)->whereIn('status', Order::OPEN)->first();
                if ($open) {
                    return $open; // one open order at a time; customer can cancel it to choose another method
                }
                $snapshot = [
                    'plan' => ['code' => $plan['code'], 'name' => $plan['name'], 'version' => $plan['version'], 'duration_days' => $plan['duration_days']],
                    'method' => ['code' => $methodCode] + $method,
                    'profile' => $profile,
                    'synthetic' => $trial || $this->config->isSynthetic(),
                    'policy_version' => config('novel_helper.policy_version'),
                    'created_at_utc' => now()->utc()->toIso8601String(),
                ];
                $order = Order::create([
                    'public_id' => (string) Str::ulid(),
                    'user_id' => $user->id,
                    'idempotency_key' => $idempotencyKey,
                    'status' => Order::AWAITING,
                    'plan_code' => $plan['code'],
                    'plan_name' => $plan['name'],
                    'plan_version' => $plan['version'],
                    'duration_days' => $plan['duration_days'],
                    'payment_profile' => $profile,
                    'method_code' => $methodCode,
                    'bank_name' => $method['bank_name'],
                    'account_number' => (string) $method['account_number'],
                    'recipient_name' => $method['recipient_name'],
                    'amount_minor' => $method['amount_minor'],
                    'currency' => $method['currency'],
                    'currency_scale' => $method['currency_scale'],
                    'policy_version' => (string) config('novel_helper.policy_version'),
                    'snapshot' => $snapshot,
                ]);
                $this->audit->record($user, 'order.create', $user, null, ['order' => $order->public_id, 'method' => $methodCode]);

                return $order;
            });
        } catch (QueryException $e) {
            // Two concurrent submits with the same key: the unique index wins, return the stored one.
            $existing = Order::query()->where('user_id', $user->id)->where('idempotency_key', $idempotencyKey)->first();
            if ($existing) {
                return $existing;
            }
            throw $e;
        }
    }

    /** Customer: "Saya sudah bayar". Never grants anything. */
    public function claim(User $user, Order $order): Order
    {
        return DB::transaction(function () use ($user, $order) {
            $order = Order::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->user_id !== $user->id) {
                throw new ActionDenied('not_found');
            }
            if (in_array($order->status, [Order::AWAITING, Order::CLARIFICATION], true)) {
                $order->status = Order::PENDING;
                $order->claimed_at = now();
                $order->save();
                $this->audit->record($user, 'order.claim', $user, null, ['order' => $order->public_id]);
            }

            return $order;
        });
    }

    public function cancel(User $user, Order $order): Order
    {
        return DB::transaction(function () use ($user, $order) {
            $order = Order::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->user_id !== $user->id) {
                throw new ActionDenied('not_found');
            }
            if ($order->isOpen()) {
                $order->status = Order::CANCELLED;
                $order->decided_at = now();
                $order->save();
                $this->audit->record($user, 'order.cancel', $user, null, ['order' => $order->public_id]);
            }

            return $order;
        });
    }

    /**
     * Staff approval after matching a REAL bank credit. Atomic and idempotent:
     *  - replaying an approved order changes nothing;
     *  - (account_number, bank_reference) is unique, so one transfer pays one order;
     *  - the grant starts at max(now, end of current open Premium) so no paid time is lost.
     *
     * @param array{bank_reference:string, amount:string, currency:string, received_at:string, account_checked:bool, note?:?string} $s
     * @return array{changed:bool, grant:?AccessGrant}
     */
    public function approve(User $actor, int $orderId, array $s): array
    {
        if (empty($s['account_checked'])) {
            throw new ActionDenied('settlement_not_verified');
        }
        $reference = trim((string) ($s['bank_reference'] ?? ''));
        if (! preg_match('/^[A-Za-z0-9._\/ :-]{4,128}$/', $reference)) {
            throw new ActionDenied('settlement_reference_required');
        }

        try {
            return $this->applyApproval($actor, $orderId, ['bank_reference' => $reference] + $s);
        } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
            // This legacy path records an actual statement reference. Never infer
            // a bank match from a manual decision or swallow an unrelated failure.
            if (Settlement::where('account_number', Order::findOrFail($orderId)->account_number)
                ->where('bank_reference', $reference)->exists()) {
                throw new ActionDenied('settlement_already_used');
            }
            throw $e;
        }
    }

    /** The panel records a human decision without asserting a bank transaction. */
    public function approveManual(User $actor, int $orderId): array
    {
        return $this->applyApproval($actor, $orderId, null);
    }

    private function applyApproval(User $actor, int $orderId, ?array $s): array
    {
        return DB::transaction(function () use ($actor, $orderId, $s) {
            $order = Order::query()->whereKey($orderId)->lockForUpdate()->first() ?? throw new ActionDenied('not_found');
            $ids = array_values(array_unique(array_filter([$actor->id, $order->user_id])));
            $users = User::query()->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $requestStamp = $actor->security_stamp;
            $actor = $users->get($actor->id);
            if (! $actor || ! $actor->isStaff() || ! $actor->isActive()) {
                throw new ActionDenied('not_staff');
            }
            if ($s === null && ($actor->must_change_password || ! $actor->hasMfa()
                || ! hash_equals($requestStamp, $actor->security_stamp))) {
                throw new ActionDenied('not_staff');
            }
            $customer = $users->get($order->user_id) ?? throw new ActionDenied('customer_missing');
            if (! $customer->isActive()) {
                throw new ActionDenied('customer_suspended');
            }
            $this->authorizeDecision($actor, $order, $customer);
            if ($order->status === Order::APPROVED) {
                return ['changed' => false, 'grant' => $order->grant];
            }
            if (! $order->isOpen()) {
                throw new ActionDenied('order_not_open');
            }
            if ($s === null && ! $order->canApproveManually()) {
                throw new ActionDenied('claim_required');
            }
            $settlement = $s === null ? null : $this->recordSettlement($actor, $order, $s);

            $current = AccessGrant::query()->where('user_id', $customer->id)->open()
                ->orderByDesc('ends_at')->lockForUpdate()->first()?->ends_at;
            $start = $current && $current->isFuture() ? $current : now();
            $grant = AccessGrant::create([
                'user_id' => $customer->id,
                'source' => AccessGrant::SOURCE_ORDER,
                'order_id' => $order->id,
                'starts_at' => $start,
                'ends_at' => $start->copy()->addDays($order->duration_days),
                'status' => AccessGrant::GRANTED,
                'granted_by' => $actor->id,
            ]);
            $order->status = Order::APPROVED;
            $order->approval_mode = $settlement ? Order::BANK_SETTLEMENT : Order::MANUAL_APPROVAL;
            $order->decided_at = now();
            $order->decided_by = $actor->id;
            $order->save();
            $this->audit->record($actor, 'payment.approve', $customer, null, [
                'order' => $order->public_id,
                'mode' => $order->approval_mode,
                'synthetic' => (bool) ($order->snapshot['synthetic'] ?? false),
                ...($settlement ? ['settlement_id' => $settlement->id] : []),
                'grant_id' => $grant->id,
                'starts_at' => $grant->starts_at->toIso8601String(),
                'ends_at' => $grant->ends_at->toIso8601String(),
            ]);

            return ['changed' => true, 'grant' => $grant];
        }, 3);
    }

    private function recordSettlement(User $actor, Order $order, array $s): Settlement
    {
        // The settlement must match the frozen order snapshot exactly — no FX, no tolerance.
        $amount = Money::parse((string) $s['amount'], $order->currency_scale);
        if ($amount === null || $amount !== $order->amount_minor) {
            throw new ActionDenied('settlement_amount_mismatch');
        }
        if (strtoupper((string) $s['currency']) !== $order->currency) {
            throw new ActionDenied('settlement_currency_mismatch');
        }
        $received = Carbon::parse((string) $s['received_at'], 'UTC');
        if ($received->isFuture() || $received->lt($order->created_at->copy()->utc()->startOfDay())) {
            throw new ActionDenied('settlement_date_invalid');
        }

        return Settlement::create([
            'order_id' => $order->id,
            'account_number' => $order->account_number,
            'bank_reference' => $s['bank_reference'],
            'amount_minor' => $amount,
            'currency' => $order->currency,
            'received_at' => $received,
            'verified_by' => $actor->id,
            'verified_by_ref' => Pseudonym::forEmail($actor->email),
            'note' => $s['note'] ?? null,
        ]);
    }

    public function reject(User $actor, int $orderId, string $reason): Order
    {
        return $this->decide($actor, $orderId, Order::REJECTED, $reason, 'payment.reject');
    }

    public function clarify(User $actor, int $orderId, string $note): Order
    {
        return $this->decide($actor, $orderId, Order::CLARIFICATION, $note, 'payment.clarify');
    }

    private function authorizeDecision(User $actor, Order $order, ?User $customer): void
    {
        if ($actor->id === $order->user_id) {
            throw new ActionDenied('self_action');
        }
        if ($order->payment_profile === StagingTrial::PROFILE || StagingTrial::isolated($actor)) {
            if ($order->payment_profile !== StagingTrial::PROFILE || ! StagingTrial::enabled($actor, 'reviewer')
                || ! StagingTrial::enabled($customer, 'buyer')) {
                throw new ActionDenied('not_staff');
            }
        }
    }

    private function decide(User $actor, int $orderId, string $status, string $reason, string $action): Order
    {
        if (mb_strlen(trim($reason)) < 5) {
            throw new ActionDenied('reason_required');
        }

        return DB::transaction(function () use ($actor, $orderId, $status, $reason, $action) {
            $order = Order::query()->whereKey($orderId)->lockForUpdate()->first() ?? throw new ActionDenied('not_found');
            $actor = User::query()->whereKey($actor->id)->lockForUpdate()->first();
            if (! $actor || ! $actor->isStaff() || ! $actor->isActive()) {
                throw new ActionDenied('not_staff');
            }
            $this->authorizeDecision($actor, $order, $order->user);
            if (! $order->isOpen()) {
                throw new ActionDenied('order_not_open');
            }
            $order->status = $status;
            $order->decision_note = $reason;
            $order->decided_at = now();
            $order->decided_by = $actor->id;
            $order->save();
            $this->audit->record($actor, $action, $order->user, $reason, ['order' => $order->public_id]);

            return $order;
        });
    }
}
