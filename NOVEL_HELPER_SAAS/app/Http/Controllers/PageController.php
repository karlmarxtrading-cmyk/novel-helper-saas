<?php

namespace App\Http\Controllers;

use App\Billing\Money;
use App\Billing\PaymentConfig;

class PageController extends Controller
{
    public function __construct(private PaymentConfig $payments) {}

    private function shared(): array
    {
        return [
            'plan' => $this->payments->plan(),
            'methods' => $this->payments->methods(),
            'support' => $this->payments->supportContacts(),
            'stagingPreview' => $this->payments->isStagingPreview(),
            'checkoutOpen' => $this->payments->checkoutOpen(),
            'profile' => $this->payments->profileName(),
            'synthetic' => $this->payments->isSynthetic(),
        ];
    }

    public function home()
    {
        $user = request()->user();
        $writingUrl = ! $user ? route('register') : (app(\App\Accounts\AccessService::class)->studioDenial($user) === null ? url('/studio/') : route('upgrade'));

        return view('pages.home', $this->shared() + ['writingUrl' => $writingUrl]);
    }

    public function pricing()
    {
        return view('pages.pricing', $this->shared());
    }

    public function support()
    {
        return view('pages.support', $this->shared());
    }

    public function terms()
    {
        return view('pages.terms', $this->shared());
    }

    public function privacy()
    {
        return view('pages.privacy', $this->shared());
    }

    public function paymentPolicy()
    {
        return view('pages.payment-policy', $this->shared());
    }
}
