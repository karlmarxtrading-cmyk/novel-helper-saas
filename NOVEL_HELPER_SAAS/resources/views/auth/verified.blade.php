@extends('layouts.app')
@section('title', __('edition.verified'))
@section('content')
<section class="auth-panel"><h1>{{ __('edition.verified') }}</h1>
    <p>{{ __('business.used') }}</p><a class="btn" href="{{ route('account') }}">{{ __('Akun saya') }}</a></section>
@endsection
