@extends('layouts.app')
@section('title', __('Lupa kata sandi'))
@section('content')
<section class="card narrow">
    <h1>{{ __('Lupa kata sandi') }}</h1>
    <form method="POST" action="{{ route('password.email') }}">
        @csrf
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required value="{{ old('email') }}">
        <button type="submit" class="btn">{{ __('Kirim tautan reset') }}</button>
    </form>
    <p><a href="{{ route('login') }}">{{ __('Kembali ke Masuk') }}</a></p>
</section>
@endsection
