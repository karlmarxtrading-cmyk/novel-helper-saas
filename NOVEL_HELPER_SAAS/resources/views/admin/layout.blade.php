@extends('layouts.app')
@section('body_class', 'admin')
@section('content')
<div class="admin-shell">
    <nav class="admin-nav" aria-label="Admin">
        <p class="muted small">{{ auth()->user()->email }} · <strong>{{ auth()->user()->role }}</strong></p>
        <a href="{{ route('admin.dashboard') }}" @if(request()->routeIs('admin.dashboard')) aria-current="page" @endif>{{ __('Ringkasan') }}</a>
        <a href="{{ route('admin.users.index') }}" @if(request()->routeIs('admin.users.*')) aria-current="page" @endif>Users</a>
        <a href="{{ route('admin.payments.index') }}" @if(request()->routeIs('admin.payments.*')) aria-current="page" @endif>{{ __('business.queue') }} <span class="nav-count">{{ \App\Models\Order::query()->forReview(auth()->user())->whereIn('status', \App\Models\Order::OPEN)->count() }}</span></a>
        <a href="{{ route('admin.grants') }}" @if(request()->routeIs('admin.grants')) aria-current="page" @endif>{{ __('Riwayat Premium') }}</a>
        <a href="{{ route('admin.audit') }}" @if(request()->routeIs('admin.audit')) aria-current="page" @endif>Audit</a>
    </nav>
    <div class="admin-main">@yield('admin')</div>
</div>
@endsection
