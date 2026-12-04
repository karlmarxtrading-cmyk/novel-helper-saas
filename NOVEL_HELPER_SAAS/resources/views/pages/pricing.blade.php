@extends('layouts.app')
@section('title', __('Harga'))
@section('content')
<h1>{{ __('Harga') }}</h1>
@if($stagingPreview)
    @include('partials.staging-prices')
    @if($checkoutOpen)<a class="btn" href="{{ auth()->check() ? route('upgrade') : route('register') }}">{{ __('business.request') }} →</a>@endif
    @include('partials.support')
@else
<section class="card">
    <h2>{{ $plan['name'] }}</h2>
    <p>{{ __('Satu paket: akses editor Novel Helper selama masa Premium aktif. Transfer bank manual, prabayar, tanpa debit otomatis.') }}</p>
    <p><strong>{{ __('Durasi:') }}</strong>
        @if($plan['duration_days']) {{ $plan['duration_days'] }} {{ __('hari') }} @else <span class="tag warn">{{ __('BELUM DITETAPKAN Owner') }}</span> @endif
    </p>
    @if($methods)
        <p><strong>{{ __('Harga per metode transfer (tetap, bukan konversi kurs):') }}</strong></p>
        <ul class="plain">
            @foreach($methods as $m)
                <li>{{ $m['label'] }} — {{ \App\Billing\Money::format($m['amount_minor'], $m['currency'], $m['currency_scale']) }}</li>
            @endforeach
        </ul>
        @if($synthetic)<p class="tag warn">{{ __('Profil UJI SINTETIS: rekening di atas bukan rekening nyata.') }}</p>@endif
    @endif
    @if(!$checkoutOpen)
        <p class="notice warn">{{ __('Pembayaran belum dibuka. Pemesanan akan tersedia setelah Owner mengesahkan paket, durasi, rekening dan kebijakan.') }}</p>
    @endif
    <p><a class="btn" href="{{ auth()->check() ? route('upgrade') : route('register') }}">{{ __('Lanjut') }}</a></p>
</section>
<p class="muted">{{ __('Suspend akun oleh pengelola mencabut Premium dan menjadikan akses Free; lihat Ketentuan.') }}</p>
@endif
@endsection
