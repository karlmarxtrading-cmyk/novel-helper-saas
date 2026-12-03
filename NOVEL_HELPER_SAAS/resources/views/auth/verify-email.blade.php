@extends('layouts.app')
@section('title', __('Verifikasi email'))
@section('content')
<section class="card narrow">
    <h1>{{ __('Verifikasi email') }}</h1>
    <p>{{ __('Verifikasi email diperlukan untuk membuat order pembayaran. Dashboard tetap dapat Anda pakai.') }}</p>
    <form method="POST" action="{{ route('verification.send') }}">@csrf<button class="btn" type="submit">{{ __('Kirim ulang tautan verifikasi') }}</button></form>
    <p><a href="{{ route('account') }}">{{ __('Kembali ke akun') }}</a></p>
</section>
@endsection
