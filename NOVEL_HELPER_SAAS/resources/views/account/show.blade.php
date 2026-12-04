@extends('layouts.app')
@section('title', __('Akun saya'))
@section('content')
<header class="desk-heading"><p class="eyebrow">Novel Helper</p><h1>{{ __('edition.workspace') }}</h1>
    <p>{{ __('business.hello', ['name' => $user->name]) }}</p></header>
<div class="member-grid">
    <section class="desk-card"><h2>{{ __('Profil') }}</h2><strong>{{ $user->name }}</strong><p>{{ $user->email }}</p>
        @if($user->hasVerifiedEmail())<span class="status-pill">{{ __('edition.verified') }}</span>
        @else<p>{{ __('edition.unverified') }}</p><form method="POST" action="{{ route('verification.send') }}">@csrf<button class="linklike">{{ __('Kirim ulang tautan') }}</button></form>@endif
    </section>
    <section class="desk-card request-card"><h2>{{ __('business.membership') }}</h2><span class="status-pill" data-testid="tier">{{ $tier === 'premium' ? 'Premium' : 'Free' }}</span>
        @if($tier === 'premium')
            <p>{{ __('edition.active') }} <time datetime="{{ $endsAt->toIso8601String() }}">{{ $endsAt->copy()->timezone('Asia/Jakarta')->locale(app()->getLocale())->isoFormat('D MMMM YYYY, HH:mm') }} WIB</time> · {{ __('edition.daysLeft', ['n' => (int)ceil(now()->diffInDays($endsAt, false))]) }}</p>
        @elseif(!$openOrder)<p>{{ __('edition.free') }}</p>@endif
        @if($previousEnd && $tier !== 'premium')<p>{{ __('edition.expired') }} {{ \Illuminate\Support\Carbon::parse($previousEnd)->timezone('Asia/Jakarta')->format('Y-m-d') }}.</p>@endif
        @if($latestOrder)@include('partials.request-reference', ['order' => $latestOrder])@endif
        <div class="card-links"><a href="{{ route('upgrade') }}">{{ $openOrder ? __('business.viewRequest') : ($tier === 'premium' ? __('business.extend') : __('business.request')) }} →</a>
        <a href="{{ route('orders.index') }}">{{ __('Riwayat order') }}</a></div>
    </section>
    <section class="desk-card"><h2>{{ __('Buka Novel Helper') }}</h2><p>{{ __('business.studioHelp') }}</p>
        <a class="btn" data-testid="open-studio" href="{{ $canOpenStudio ? '/studio/' : route('upgrade') }}">{{ $canOpenStudio ? __('Buka Novel Helper') : __('business.request') }} ↗</a>
    </section>
    <section class="desk-card"><h2>{{ __('business.data') }}</h2><p>{{ __('edition.backupBody') }}</p>
        <p class="muted small">{{ __('edition.privacyBody') }}</p><div class="card-links">
        <a href="{{ route('password.change') }}">{{ __('Ganti kata sandi') }}</a>
        <form method="POST" action="{{ route('logout') }}">@csrf<button class="linklike">{{ __('Keluar') }}</button></form></div>
    </section>
</div>
@endsection
