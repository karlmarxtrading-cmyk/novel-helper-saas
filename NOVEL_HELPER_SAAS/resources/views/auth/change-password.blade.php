@extends('layouts.app')
@section('title', __('Ganti kata sandi'))
@section('content')
<section class="card narrow">
    <h1>{{ __('Ganti kata sandi') }}</h1>
    @if($forced)<p class="notice warn">{{ __('Akun ini memakai kata sandi sementara. Ganti sekarang untuk melanjutkan.') }}</p>@endif
    <form method="POST" action="{{ route('password.change.update') }}">
        @csrf @method('PUT')
        <label for="current_password">{{ __('Kata sandi saat ini') }}</label>
        <input id="current_password" name="current_password" type="password" autocomplete="current-password" required>
        <label for="password">{{ __('Kata sandi baru (min. 10 karakter)') }}</label>
        <input id="password" name="password" type="password" autocomplete="new-password" required>
        <label for="password_confirmation">{{ __('Ulangi kata sandi baru') }}</label>
        <input id="password_confirmation" name="password_confirmation" type="password" autocomplete="new-password" required>
        <button type="submit" class="btn">{{ __('Simpan') }}</button>
    </form>
</section>
@endsection
