<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="same-origin">
    <title>@yield('title', __('edition.studio')) · Novel Helper</title>
    <meta name="description" content="{{ __('edition.desc') }}">
    @if(app()->environment('staging') || auth()->check())<meta name="robots" content="noindex, nofollow">@endif
    @if(request()->routeIs('home','pricing','support'))
        <link rel="canonical" href="{{ url()->current() }}">
        <meta property="og:title" content="Novel Helper · {{ __('edition.studio') }}">
        <meta property="og:description" content="{{ __('edition.desc') }}">
        <meta property="og:url" content="{{ url()->current() }}">
        <meta property="og:type" content="website">
        <meta property="og:image" content="{{ asset('media/novel/edit.webp') }}">
    @endif
    <link rel="icon" href="{{ asset('media/novel/mark.png') }}">
    <script src="{{ asset('js/edition.js') }}"></script>
    <link rel="stylesheet" href="{{ asset('css/portal.css') }}">
    <link rel="stylesheet" href="{{ asset('css/edition.css') }}">
    <script src="{{ asset('js/portal.js') }}" defer></script>
</head>
<body class="@yield('body_class')">
<a class="skip" href="#main">{{ __('Lewati ke konten') }}</a>
<header class="mast"><div class="mast-inner">
    <a class="wordmark" href="{{ route('home') }}"><img width="33" height="33" alt="" src="{{ asset('media/novel/mark.png') }}">Novel Helper</a>
    <button class="mobile-menu" type="button" aria-expanded="false" aria-controls="site-nav">Menu <span aria-hidden="true">☰</span></button>
    <nav id="site-nav" aria-label="{{ __('Navigasi utama') }}">
        <a href="{{ route('home') }}#produk">{{ __('edition.product') }}</a><a href="{{ route('home') }}#workflow">{{ __('edition.how') }}</a>
        <a href="{{ route('pricing') }}">{{ __('Harga') }}</a><a href="{{ route('support') }}">{{ __('Bantuan') }}</a>
        <div class="preferences">
        @foreach(['id','en'] as $locale)
            <a href="{{ request()->fullUrlWithQuery(['lang' => $locale]) }}" lang="{{ $locale }}" @if(app()->getLocale()===$locale) aria-current="true" @endif>{{ strtoupper($locale) }}</a>
        @endforeach
        <button type="button" class="theme" aria-label="{{ __('edition.theme') }}" title="{{ __('edition.theme') }}"><span aria-hidden="true">◐</span></button></div>
        @auth
            @if(auth()->user()->isStaff())<a href="{{ route('admin.dashboard') }}">Admin</a>@endif
            <a class="btn small" href="{{ route('account') }}">{{ __('Akun') }}</a>
        @else
            <a href="{{ route('login') }}">{{ __('Masuk') }}</a><a class="btn small" href="{{ route('register') }}">{{ __('Daftar') }}</a>
        @endauth
    </nav>
</div></header>
<main id="main" tabindex="-1">
    @include('partials.flash')
    @yield('content')
</main>
<footer class="folio"><div class="wordmark">Novel Helper</div><div><a href="{{ route('pricing') }}">{{ __('Harga') }}</a> <a href="{{ route('support') }}">{{ __('Bantuan') }}</a> <a href="{{ route('privacy') }}">{{ __('Privasi') }}</a> <a href="{{ route('terms') }}">{{ __('Ketentuan') }}</a> <a href="{{ route('payment-policy') }}">{{ __('Kebijakan pembayaran') }}</a></div></footer>
</body>
</html>
