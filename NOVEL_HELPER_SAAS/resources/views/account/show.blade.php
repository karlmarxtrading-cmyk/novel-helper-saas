@extends('layouts.app')
@section('title', __('Akun saya'))
@section('content')
<header class="account-title"><p class="eyebrow">{{ __('edition.workspace') }}</p><h1>{{ __('edition.welcome') }} <em>{{ $user->name }}.</em></h1><p class="muted">{{ $user->email }}</p></header>
<div class="account-grid"><div>
<section class="membership"><span class="tag" data-testid="tier">{{ $tier === 'premium' ? 'Premium' : 'Free' }}</span>
<h2>{{ __('edition.workspace') }}</h2>
@if($tier === 'premium')
  <p>{{ __('edition.active') }} <time title="{{ $endsAt->copy()->utc()->toIso8601String() }}" datetime="{{ $endsAt->toIso8601String() }}">{{ $endsAt->copy()->timezone('Asia/Jakarta')->locale(app()->getLocale())->isoFormat('D MMMM YYYY, HH:mm') }} WIB</time> · {{ __('edition.daysLeft',['n'=>(int)ceil(now()->diffInDays($endsAt,false))]) }}</p>
@else
  <p>{{ __('edition.free') }}</p>
  @if($previousEnd)<p>{{ __('edition.expired') }} {{ \Illuminate\Support\Carbon::parse($previousEnd)->timezone('Asia/Jakarta')->format('Y-m-d H:i') }} WIB.</p>@endif
@endif
@if($canOpenStudio)<a class="btn" href="/studio/" data-testid="open-studio">{{ __('Buka Novel Helper') }} ↗</a>
@else<a class="btn" href="{{ route('upgrade') }}" data-testid="open-studio">{{ __('edition.choose') }} ↗</a>@endif
</section>
<section class="account-block"><h2>{{ __('edition.accountPlan') }}</h2><p>Novel Helper Premium · {{ $plan['duration_days'] }} {{ __('hari') }}</p>
@foreach($methods as $m)<div class="account-row"><span>{{ $m['label'] }}</span><strong>{{ \App\Billing\Money::format($m['amount_minor'],$m['currency'],$m['currency_scale'],app()->getLocale()) }}</strong></div>@endforeach
</section>
<section class="account-block"><h2>{{ __('edition.orders') }}</h2>
@if($latestOrder)<p><a href="{{ route('orders.show',$latestOrder) }}">{{ $latestOrder->public_id }}</a> · {{ __('status.'.$latestOrder->status) }}</p><p>{{ $latestOrder->bank_name }} · {{ $latestOrder->formattedAmount() }} · {{ $latestOrder->created_at->copy()->timezone('Asia/Jakarta')->format('Y-m-d H:i') }} WIB</p>
@else<p>{{ __('edition.empty') }}</p>@endif<a class="quiet" href="{{ route('orders.index') }}">{{ __('Riwayat order') }} →</a></section>
</div><aside>
<section class="account-block"><h2>{{ __('edition.security') }}</h2>
@if($user->hasVerifiedEmail())<p>{{ __('edition.verified') }}</p>@else<p>{{ __('edition.unverified') }}</p><form method="POST" action="{{ route('verification.send') }}">@csrf<button class="linklike">{{ __('Kirim ulang tautan') }}</button></form>@endif
<a href="{{ route('password.change') }}">{{ __('Ganti kata sandi') }}</a>
<form method="POST" action="{{ route('logout') }}">@csrf<button class="linklike">{{ __('Keluar') }}</button></form></section>
<section class="account-block"><h2>{{ __('edition.backup') }}</h2><p>{{ __('edition.backupBody') }}</p><p>{{ __('edition.privacyBody') }}</p></section>
@include('partials.support')
</aside></div>
@endsection
