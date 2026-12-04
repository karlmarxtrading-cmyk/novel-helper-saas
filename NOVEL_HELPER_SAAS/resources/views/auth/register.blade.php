@extends('layouts.app')
@section('title', __('Daftar'))
@section('content')
<section class="auth-panel"><p class="eyebrow">Novel Helper</p>
    <h1>{{ __('Daftar') }}</h1><p class="muted">{{ __('business.authRegister') }}</p>
    <form method="POST" action="{{ route('register') }}" novalidate>
        @csrf
        <label for="name">{{ __('Nama tampilan') }}</label>
        <input id="name" name="name" type="text" autocomplete="name" required value="{{ old('name') }}">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required value="{{ old('email') }}">
        <label for="password">{{ __('Kata sandi (min. 10 karakter)') }}</label>
        <div class="password-field"><input id="password" name="password" type="password" autocomplete="new-password" required><button type="button" data-password="password" data-show="{{ __('business.show') }}" data-hide="{{ __('business.hide') }}" aria-controls="password" aria-pressed="false">{{ __('business.show') }}</button></div>
        <label for="password_confirmation">{{ __('Ulangi kata sandi') }}</label>
        <input id="password_confirmation" name="password_confirmation" type="password" autocomplete="new-password" required>
        <button type="submit" class="btn">{{ __('Daftar') }}</button>
    </form>
    <p class="auth-links"><a href="{{ route('login') }}">{{ __('Sudah punya akun? Masuk') }}</a></p>
</section>
@endsection
