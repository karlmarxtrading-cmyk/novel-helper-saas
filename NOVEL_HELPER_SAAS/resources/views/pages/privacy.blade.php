@extends('layouts.app')
@section('title', __('Privasi'))
@section('content')
<h1>{{ __('Privasi') }}</h1>
<section class="card">
    <h2>{{ __('Yang disimpan server portal') }}</h2>
    <ul>
        <li>{{ __('Nama tampilan, email, hash kata sandi, role, status akun, sesi.') }}</li>
        <li>{{ __('Order, snapshot instruksi transfer, settlement yang diverifikasi, masa Premium.') }}</li>
        <li>{{ __('Catatan audit tindakan pengelola (tanpa kata sandi, token, atau isi karya).') }}</li>
    </ul>
    <h2>{{ __('Yang TIDAK pernah dikirim ke server') }}</h2>
    <p>{{ __('Naskah, Notes, Elemen Novel, relasi, revisi, judul karya, berkas yang Anda buka, dan cadangan .novelproject. Semuanya diproses dan disimpan di perangkat Anda oleh editor. Tidak ada sinkronisasi cloud, analitik, atau AI.') }}</p>
    <h2>{{ __('Batas penyimpanan lokal') }}</h2>
    <p>{{ __('Data lokal terikat pada browser, profil, dan alamat situs. Keluar, Suspend, atau berakhirnya Premium tidak menghapusnya. Akun lain yang memakai profil browser yang sama dapat melihat pustaka lokal yang sama. Retensi data server:') }} <strong>{{ __('BELUM DITETAPKAN') }}</strong>.</p>
</section>
@endsection
