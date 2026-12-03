<?php

namespace App\Http\Controllers;

use App\Accounts\AccessService;
use App\Billing\PaymentConfig;
use App\Models\Order;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class AccountController extends Controller
{
    public function __construct(private AccessService $access, private PaymentConfig $payments) {}

    public function show(Request $request)
    {
        $user = $request->user();

        return view('account.show', [
            'user' => $user,
            'tier' => $this->access->effectiveTier($user),
            'plan' => $this->payments->plan(),
            'methods' => $this->payments->methods(),
            'grant' => $this->access->activeGrant($user),
            'endsAt' => $this->access->premiumEndsAt($user),
            'latestOrder' => $user->orders()->latest('id')->first(),
            'previousEnd' => $user->grants()->where('status', 'granted')->where('ends_at', '<=', now())->max('ends_at'),
            'canOpenStudio' => $this->access->studioDenial($user) === null,
            'staffStudio' => $this->access->hasStaffStudioPermission($user),
            'openOrder' => Order::query()->where('user_id', $user->id)->whereIn('status', Order::OPEN)->latest()->first(),
            'support' => $this->payments->supportContacts(),
            'stagingPreview' => $this->payments->isStagingPreview(),
        ]);
    }

    public function upgrade(Request $request)
    {
        $user = $request->user();

        return view('account.upgrade', [
            'user' => $user,
            'tier' => $this->access->effectiveTier($user),
            'endsAt' => $this->access->premiumEndsAt($user),
            'from' => $request->query('from'),
            'plan' => $this->payments->plan(),
            'methods' => \App\Billing\StagingTrial::enabled($user, 'buyer') ? \App\Billing\StagingTrial::methods() : $this->payments->methods(),
            'blockers' => $this->payments->checkoutBlockers($user),
            'synthetic' => \App\Billing\StagingTrial::enabled($user, 'buyer') || $this->payments->isSynthetic(),
            'support' => $this->payments->supportContacts(),
            'stagingPreview' => $this->payments->isStagingPreview(),
            'openOrder' => Order::query()->where('user_id', $user->id)->whereIn('status', Order::OPEN)->latest()->first(),
            'idempotencyKey' => Str::random(32),
        ]);
    }
}
