@extends('layouts.app')
@section('title', __('Upgrade ke Premium'))
@section('content')
<h1>{{ __('Premium') }}</h1>
@if($from === 'studio')
    <p class="notice warn" role="status">{{ __('Editor Novel Helper hanya tersedia untuk Premium aktif. Akun Anda saat ini: Free.') }}</p>
@endif
@if($tier === 'premium' && !$stagingPreview)
    <p class="notice ok">{{ __('Premium aktif sampai :d UTC. Pembelian baru akan memperpanjang dari tanggal itu.', ['d' => $endsAt?->utc()->format('Y-m-d H:i')]) }}</p>
@endif
@if($stagingPreview && $blockers && ! $openOrder)
    @include('partials.staging-prices')
@elseif($openOrder)
    <section class="card"><p>{{ __('Anda memiliki order terbuka:') }} <a href="{{ route('orders.show', $openOrder) }}">{{ $openOrder->public_id }}</a> ({{ __('status.'.$openOrder->status) }}).</p></section>
@elseif($blockers)
    <section class="card">
        <p class="notice warn">{{ __('Pembayaran belum dibuka. Belum ada transaksi yang dapat dibuat.') }}</p>
        <ul class="muted">@foreach($blockers as $b)<li>{{ __('blocker.'.$b) }}</li>@endforeach</ul>
    </section>
@else
    <section class="card">
        <h2>{{ $plan['name'] }} — {{ $plan['duration_days'] }} {{ __('hari') }}</h2>
        @if($synthetic)<p class="tag warn">{{ __('Profil UJI SINTETIS: jangan transfer uang nyata.') }}</p>@endif
        @unless($user->hasVerifiedEmail())
            <p class="notice warn">{{ __('Verifikasi email Anda terlebih dahulu untuk membuat order.') }}</p>
        @endunless
        <form method="POST" action="{{ route('orders.store') }}">
            @csrf
            <input type="hidden" name="idempotency_key" value="{{ $idempotencyKey }}">
            <fieldset>
                <legend>{{ __('Pilih SATU metode transfer') }}</legend>
                @foreach($methods as $code => $m)
                    <label class="radio"><input type="radio" name="method" value="{{ $code }}" required @checked($loop->first)>
                        {{ $m['label'] }} — <strong>{{ \App\Billing\Money::format($m['amount_minor'], $m['currency'], $m['currency_scale']) }}</strong></label>
                @endforeach
            </fieldset>
            <label class="radio"><input type="checkbox" name="accept_terms" value="1" required> {{ __('Saya telah membaca Ketentuan dan Kebijakan pembayaran, termasuk aturan Suspend dan batas salinan offline.') }}</label>
            <button class="btn" type="submit">{{ __('Buat order') }}</button>
        </form>
    </section>
@endif
@include('partials.support')
@endsection
