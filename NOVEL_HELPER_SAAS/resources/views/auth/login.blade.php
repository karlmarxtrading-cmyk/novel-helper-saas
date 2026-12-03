@extends('layouts.app')
@section('title', __('Masuk'))
@section('content')
<section class="card narrow">
    <h1>{{ __('Masuk') }}</h1>
    <form method="POST" action="{{ route('login') }}" novalidate>
        @csrf
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required value="{{ old('email') }}">
        <label for="password">{{ __('Kata sandi') }}</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required>
        <button type="submit" class="btn">{{ __('Masuk') }}</button>
    </form>
    <p><a href="{{ route('register') }}">{{ __('Daftar') }}</a> · <a href="{{ route('password.request') }}">{{ __('Lupa kata sandi') }}</a></p>
</section>
@endsection
