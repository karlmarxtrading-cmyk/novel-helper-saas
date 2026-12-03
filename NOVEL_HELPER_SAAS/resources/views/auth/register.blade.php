@extends('layouts.app')
@section('title', __('Daftar'))
@section('content')
<section class="card narrow">
    <h1>{{ __('Daftar') }}</h1>
    <form method="POST" action="{{ route('register') }}" novalidate>
        @csrf
        <label for="name">{{ __('Nama tampilan') }}</label>
        <input id="name" name="name" type="text" autocomplete="name" required value="{{ old('name') }}">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required value="{{ old('email') }}">
        <label for="password">{{ __('Kata sandi (min. 10 karakter)') }}</label>
        <input id="password" name="password" type="password" autocomplete="new-password" required>
        <label for="password_confirmation">{{ __('Ulangi kata sandi') }}</label>
        <input id="password_confirmation" name="password_confirmation" type="password" autocomplete="new-password" required>
        <button type="submit" class="btn">{{ __('Daftar') }}</button>
    </form>
    <p><a href="{{ route('login') }}">{{ __('Sudah punya akun? Masuk') }}</a></p>
</section>
@endsection
