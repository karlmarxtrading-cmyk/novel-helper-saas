@extends('layouts.app')
@section('title', 'MFA')
@section('content')
<section class="card narrow">
    <h1>{{ __('Kode MFA') }}</h1>
    <form method="POST" action="{{ route('mfa.challenge') }}">
        @csrf
        <label for="code">{{ __('Kode 6 digit dari aplikasi autentikator') }}</label>
        <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required autofocus>
        <button class="btn" type="submit">{{ __('Lanjut') }}</button>
    </form>
</section>
@endsection
