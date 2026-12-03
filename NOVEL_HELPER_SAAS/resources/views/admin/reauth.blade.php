@extends('admin.layout')
@section('title', __('Konfirmasi identitas'))
@section('admin')
<section class="card narrow">
    <h1>{{ __('Konfirmasi identitas') }}</h1>
    <form method="POST" action="{{ route('admin.reauth') }}">
        @csrf
        <label for="password">{{ __('Kata sandi') }}</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required>
        <label for="code">{{ __('Kode MFA') }}</label>
        <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required>
        <button class="btn" type="submit">{{ __('Konfirmasi') }}</button>
    </form>
</section>
@endsection
