@extends('layouts.app')
@section('title', __('Akun'))
@section('content')
<h1>{{ __('Akun saya') }}</h1>
@unless($user->hasVerifiedEmail())
    <div class="notice warn" role="status">{{ __($stagingPreview ? 'Email Anda belum terverifikasi.' : 'Email belum terverifikasi. Anda tetap dapat memakai dashboard; verifikasi diperlukan untuk membuat order.') }}
        <form method="POST" action="{{ route('verification.send') }}" class="inline">@csrf<button type="submit" class="linklike">{{ __('Kirim ulang tautan') }}</button></form>
    </div>
@endunless
<section class="card">
    <p><strong>{{ $user->name }}</strong> · {{ $user->email }}</p>
    <p>{{ __('Akses:') }}
        @if($tier === 'premium')
            <span class="tag ok" data-testid="tier">Premium</span> {{ __('sampai') }} <time datetime="{{ $endsAt?->toIso8601String() }}">{{ $endsAt?->utc()->format('Y-m-d H:i') }} UTC</time>
        @else
            <span class="tag" data-testid="tier">Free</span>
        @endif
        @if($staffStudio)<span class="tag">{{ __('Izin uji studio staf') }}</span>@endif
    </p>
    @if($canOpenStudio)
        <a class="btn" href="/studio/" data-testid="open-studio">{{ __('Buka Novel Helper') }}</a>
    @else
        <a class="btn" href="{{ route('upgrade') }}" data-testid="open-studio">{{ __('Buka Novel Helper') }} — {{ __('perlu Premium') }}</a>
    @endif
    @if($openOrder)
        <p>{{ __('Order terbuka:') }} <a href="{{ route('orders.show', $openOrder) }}">{{ $openOrder->public_id }}</a> — {{ __('status.'.$openOrder->status) }}</p>
    @endif
    <p><a href="{{ route('orders.index') }}">{{ __('Riwayat order') }}</a> · <a href="{{ route('password.change') }}">{{ __('Ganti kata sandi') }}</a></p>
</section>
<section class="card">
    <h2>{{ __('Naskah Anda dan perangkat ini') }}</h2>
    <p>{{ __('Naskah, Notes dan revisi tersimpan di browser perangkat ini, bukan di akun. Keluar tidak menghapusnya. Bila perangkat dipakai bersama, akun lain di profil browser yang sama dapat melihat pustaka lokal yang sama saat membuka editor.') }}</p>
    <p>{{ __('Pindah perangkat/alamat: ekspor cadangan .novelproject dari editor (Penyimpanan & privasi → Ekspor cadangan) lalu impor di tempat baru.') }}</p>
</section>
@include('partials.support')
@endsection
