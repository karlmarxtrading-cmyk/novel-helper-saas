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
<section class="card"><h2>{{ __('business.queue') }}</h2><p>{{ __('business.queueHelp') }}</p>
    <a class="btn" href="{{ route('admin.payments.index') }}">{{ __('business.queue') }} →</a></section>
@endsection
