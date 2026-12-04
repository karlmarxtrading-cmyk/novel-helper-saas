@extends('layouts.app')
@section('title', __('Masuk'))
@section('content')
<section class="auth-panel"><p class="eyebrow">Novel Helper</p>
    <h1>{{ __('Masuk') }}</h1><p class="muted">{{ __('business.authLogin') }}</p>
    <form method="POST" action="{{ route('login') }}" novalidate>
        @csrf
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required value="{{ old('email') }}">
        <label for="password">{{ __('Kata sandi') }}</label>
        <div class="password-field"><input id="password" name="password" type="password" autocomplete="current-password" required><button type="button" data-password="password" data-show="{{ __('business.show') }}" data-hide="{{ __('business.hide') }}" aria-controls="password" aria-pressed="false">{{ __('business.show') }}</button></div>
        <button type="submit" class="btn">{{ __('Masuk') }}</button>
    </form>
    <p class="auth-links"><a href="{{ route('register') }}">{{ __('Daftar') }}</a> · <a href="{{ route('password.request') }}">{{ __('Lupa kata sandi') }}</a></p>
</section>
@endsection
