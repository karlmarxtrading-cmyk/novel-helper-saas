@extends('admin.layout')
@section('title', __('Ringkasan'))
@section('admin')
<h1>{{ __('Ringkasan') }}</h1>
<div class="grid3">
    <div class="card stat"><span>{{ __('Akun aktif') }}</span><strong>{{ $active }}</strong></div>
    <div class="card stat"><span>{{ __('Akun suspended') }}</span><strong>{{ $suspended }}</strong></div>
    <div class="card stat"><span>{{ __('Premium aktif') }}</span><strong>{{ $premium }}</strong></div>
    <div class="card stat"><span>{{ __('Pembayaran menunggu') }}</span><strong>{{ $pending }}</strong></div>
</div>
<section class="card">
    <h2>{{ __('Status pembayaran') }}</h2>
    <p>PAYMENTS_ENABLED = <strong>{{ $paymentsEnabled ? 'true' : 'false' }}</strong> · {{ __('profil') }} {{ config('novel_helper.payment_profile') }}</p>
    @if($blockers)<ul>@foreach($blockers as $b)<li>{{ __('blocker.'.$b) }}</li>@endforeach</ul>@endif
</section>
@endsection
