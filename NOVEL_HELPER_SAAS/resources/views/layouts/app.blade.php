<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="same-origin">
    <title>@yield('title', config('novel_helper.product_name')) · {{ config('novel_helper.product_name') }}</title>
    <link rel="stylesheet" href="{{ asset('css/portal.css') }}">
    <script src="{{ asset('js/portal.js') }}" defer></script>
</head>
<body class="@yield('body_class')">
<a class="skip" href="#main">{{ __('Lewati ke konten') }}</a>
<header class="topbar">
    <a class="brand" href="{{ route('home') }}">{{ config('novel_helper.product_name') }}</a>
    <nav aria-label="{{ __('Navigasi utama') }}">
        <a href="{{ route('pricing') }}">{{ __('Harga') }}</a>
        <a href="{{ route('support') }}">{{ __('Bantuan') }}</a>
        @auth
            <a href="{{ route('account') }}">{{ __('Akun') }}</a>
            @if(auth()->user()->isStaff())<a href="{{ route('admin.dashboard') }}">Admin</a>@endif
            <form method="POST" action="{{ route('logout') }}" class="inline">@csrf<button type="submit" class="linklike">{{ __('Keluar') }}</button></form>
        @else
            <a href="{{ route('login') }}">{{ __('Masuk') }}</a>
            <a href="{{ route('register') }}" class="btn small">{{ __('Daftar') }}</a>
        @endauth
        <span class="lang"><a href="?lang=id" @if(app()->getLocale()==='id') aria-current="true" @endif>ID</a> · <a href="?lang=en" @if(app()->getLocale()==='en') aria-current="true" @endif>EN</a></span>
    </nav>
</header>
<main id="main" tabindex="-1">
    @include('partials.flash')
    @yield('content')
</main>
<footer class="footer">
    <a href="{{ route('terms') }}">{{ __('Ketentuan') }}</a> ·
    <a href="{{ route('privacy') }}">{{ __('Privasi') }}</a> ·
    <a href="{{ route('payment-policy') }}">{{ __('Kebijakan pembayaran') }}</a> ·
    <a href="{{ route('support') }}">{{ __('Bantuan') }}</a>
    <p class="muted">{{ __('Naskah dan Notes Anda tetap di perangkat Anda. Portal ini hanya mengelola akun, pembayaran, dan hak akses.') }}</p>
</footer>
</body>
</html>
