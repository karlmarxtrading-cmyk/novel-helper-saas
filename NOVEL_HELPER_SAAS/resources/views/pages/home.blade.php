@extends('layouts.app')
@section('title', __('Studio novel Markdown pribadi'))
@section('content')
<section class="hero">
    <h1>{{ __('Tulis, baca, dan revisi novel Anda — tetap di perangkat Anda.') }}</h1>
    <p class="lead">{{ __('Novel Helper adalah studio naskah Markdown: mode Baca, Edit dan Split, navigasi bab, 15 kategori Elemen Novel, Notes, pencarian & ganti, riwayat revisi, serta cadangan .novelproject. Naskah disimpan di browser Anda, bukan di server kami.') }}</p>
    <p>
        @auth
            <a class="btn" href="{{ route('account') }}">{{ __('Ke akun saya') }}</a>
        @else
            <a class="btn" href="{{ route('register') }}">{{ __('Daftar gratis') }}</a>
            <a class="btn ghost" href="{{ route('login') }}">{{ __('Masuk') }}</a>
        @endauth
    </p>
    <p class="muted">{{ __('Editor Novel Helper hanya tersedia untuk akun Premium aktif. Akun gratis dapat melihat status akun, harga, dan bantuan.') }}</p>
</section>

<section class="grid3" aria-label="{{ __('Fitur') }}">
    <div class="card"><h2>{{ __('Lokal lebih dulu') }}</h2><p>{{ __('Autosave ke IndexedDB perangkat, simpan langsung ke berkas Markdown Anda, dan cadangan .novelproject v1/v2.') }}</p></div>
    <div class="card"><h2>{{ __('Elemen Novel & Notes') }}</h2><p>{{ __('Tokoh, latar, alur dan 12 kategori lain dengan relasi dan rujukan bab — semuanya di perangkat Anda.') }}</p></div>
    <div class="card"><h2>{{ __('Tanpa AI, tanpa analitik') }}</h2><p>{{ __('Portal tidak membaca, mengunggah, atau menyimpan isi karya Anda.') }}</p></div>
</section>

<section class="card demo" aria-labelledby="demo-h">
    <h2 id="demo-h">{{ __('Contoh statis (bukan editor)') }}</h2>
    <p class="muted">{{ __('Cuplikan tampilan mode Baca untuk ilustrasi. Ini gambar statis, bukan aplikasi.') }}</p>
    <div class="demo-page" aria-hidden="true">
        <p class="demo-ch">{{ __('Bab 1 · Hujan Pertama') }}</p>
        <p>{{ __('Hujan turun tanpa permisi di atas atap seng, dan Laras tahu malam itu ia harus memilih…') }}</p>
        <p class="demo-ch">{{ __('Bab 2 · Surat yang Tertunda') }}</p>
    </div>
</section>
@endsection
