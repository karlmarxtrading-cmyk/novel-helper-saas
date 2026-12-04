@extends('layouts.app')
@section('title', __('business.request'))
@section('content')
<header class="desk-heading"><p class="eyebrow">Novel Helper Premium</p>
    <h1>{{ __('business.request') }}</h1><p>{{ __('business.intro', ['days' => $plan['duration_days']]) }}</p>
    @if($from === 'studio')<p class="notice">{{ __('Editor Novel Helper hanya tersedia untuk Premium aktif. Akun Anda saat ini: Free.') }}</p>@endif
    @if($tier === 'premium')<p>{{ __('edition.active') }} {{ $endsAt?->utc()->format('Y-m-d H:i') }} UTC.</p>@endif
</header>
@if($blockers && !$openOrder)
    @include('partials.staging-prices', ['checkoutOpen' => false])
@else
<div class="request-grid">
    <section class="desk-card"><p class="step">01 / 03</p><h2>{{ __('business.chooseBank') }}</h2>
        @if($openOrder)
            <div class="bank-option chosen"><strong>{{ $openOrder->bank_name }} — {{ $openOrder->recipient_name }}</strong>
            <code>{{ $openOrder->account_number }}</code><span>{{ $openOrder->formattedAmount() }}</span></div>
        @else
        <fieldset class="banks"><legend class="sr-only">{{ __('Pilih SATU metode transfer') }}</legend>
            @foreach($methods as $code => $m)<label class="bank-option">
                <input form="request-premium" type="radio" name="method" value="{{ $code }}" required @checked(old('method', array_key_first($methods)) === $code)>
                <span><strong>{{ $m['label'] }}</strong><code>{{ $m['account_number'] }}</code>
                <span>{{ \App\Billing\Money::format($m['amount_minor'], $m['currency'], $m['currency_scale'], app()->getLocale()) }}</span></span>
            </label>@endforeach
        </fieldset>
        @endif
        <p class="muted small">{{ $synthetic ? __('Profil UJI SINTETIS: jangan transfer uang nyata.') : __('business.exact') }}</p>
    </section>
    <section class="desk-card request-card"><p class="step">02 / 03</p><h2>{{ __('business.record') }}</h2>
        @if($openOrder)
            @include('partials.request-reference', ['order' => $openOrder])
            @if($openOrder->decision_note)<p>{{ $openOrder->decision_note }}</p>@endif
            @if($openOrder->status !== \App\Models\Order::PENDING)
                <form method="POST" action="{{ route('orders.claim', $openOrder) }}">@csrf<input type="hidden" name="return_to" value="upgrade"><button class="btn ghost">{{ __('Saya sudah bayar') }}</button></form>
            @endif
            <form method="POST" action="{{ route('orders.cancel', $openOrder) }}">@csrf<button class="linklike">{{ __('Batalkan order ini') }}</button></form>
        @elseif(!$user->hasVerifiedEmail())
            <p>{{ __('Verifikasi email Anda terlebih dahulu untuk membuat order.') }}</p>
            <form method="POST" action="{{ route('verification.send') }}">@csrf<button class="btn">{{ __('Kirim ulang tautan') }}</button></form>
        @else
            <p>{{ __('business.recordHelp') }}</p>
            <form id="request-premium" method="POST" action="{{ route('orders.store') }}">@csrf
                <input type="hidden" name="idempotency_key" value="{{ $idempotencyKey }}"><input type="hidden" name="return_to" value="upgrade">
                <label class="radio"><input type="checkbox" name="accept_terms" value="1" required><span>{{ __('business.accept') }} <a href="{{ route('terms') }}">{{ __('Ketentuan') }}</a> &amp; <a href="{{ route('payment-policy') }}">{{ __('Kebijakan pembayaran') }}</a>.</span></label>
                <button class="btn">{{ __('business.submit') }}</button>
            </form>
        @endif
    </section>
    <section class="desk-card"><p class="step">03 / 03</p><h2>{{ __('business.activate') }}</h2>
        <p>{{ __('business.activateHelp', ['days' => $plan['duration_days']]) }}</p>
        <p>{{ __('business.renew') }}</p><a class="quiet" href="{{ route('account') }}">{{ __('Akun saya') }} →</a>
    </section>
</div>
@endif
@include('partials.support')
@endsection
