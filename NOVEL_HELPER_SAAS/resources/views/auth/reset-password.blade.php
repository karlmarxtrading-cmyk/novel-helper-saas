@extends('layouts.app')
@section('title', __('Reset kata sandi'))
@section('content')
<section class="card narrow">
    <h1>{{ __('Reset kata sandi') }}</h1>
    <form method="POST" action="{{ route('password.update') }}">
        @csrf
        <input type="hidden" name="token" value="{{ $token }}">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required value="{{ old('email', $email) }}">
        <label for="password">{{ __('Kata sandi baru') }}</label>
        <input id="password" name="password" type="password" autocomplete="new-password" required>
        <label for="password_confirmation">{{ __('Ulangi kata sandi') }}</label>
        <input id="password_confirmation" name="password_confirmation" type="password" autocomplete="new-password" required>
        <button type="submit" class="btn">{{ __('Simpan') }}</button>
    </form>
</section>
@endsection
