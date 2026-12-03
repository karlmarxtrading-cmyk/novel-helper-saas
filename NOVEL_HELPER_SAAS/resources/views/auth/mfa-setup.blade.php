@extends('layouts.app')
@section('title', 'MFA')
@section('content')
<section class="card narrow">
    <h1>{{ __('Aktifkan MFA (wajib untuk staf)') }}</h1>
    <p>{{ __('Pindai kode QR dengan aplikasi autentikator (TOTP), atau masukkan kunci secara manual.') }}</p>
    <img src="{{ $qr }}" alt="{{ __('Kode QR TOTP') }}" width="200" height="200">
    <p><code class="secret" data-testid="mfa-secret">{{ $secret }}</code></p>
    <form method="POST" action="{{ route('mfa.setup') }}">
        @csrf
        <label for="code">{{ __('Kode 6 digit') }}</label>
        <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required>
        <button class="btn" type="submit">{{ __('Aktifkan') }}</button>
    </form>
</section>
@endsection
