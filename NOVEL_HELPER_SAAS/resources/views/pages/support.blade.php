@extends('layouts.app')
@section('title', __('Bantuan'))
@section('content')
<h1>{{ __('Bantuan') }}</h1>
@include('partials.support')
@if(empty($support))
<p class="card">{{ __('Kontak bantuan akan diumumkan setelah profil pembayaran dan dukungan disahkan Owner.') }}</p>
@endif
<section class="card">
    <h2>{{ __('Pertanyaan umum') }}</h2>
    <dl>
        <dt>{{ __('Di mana naskah saya disimpan?') }}</dt>
        <dd>{{ __('Di browser perangkat Anda (IndexedDB) dan di berkas yang Anda simpan sendiri. Server portal tidak menerima isi naskah.') }}</dd>
        <dt>{{ __('Saya pindah perangkat atau alamat situs berubah.') }}</dt>
        <dd>{{ __('Data browser terikat pada alamat situs dan perangkat. Ekspor cadangan .novelproject dari editor lama, lalu impor di editor baru. Tidak ada sinkronisasi cloud.') }}</dd>
        <dt>{{ __('Saya memakai komputer bersama.') }}</dt>
        <dd>{{ __('Keluar dari akun TIDAK menghapus naskah di browser itu, dan akun lain di profil browser yang sama dapat melihat pustaka lokal yang sama saat membuka editor. Gunakan profil browser terpisah, ekspor cadangan, lalu hapus data situs secara manual bila perlu.') }}</dd>
        @if($checkoutOpen || !$stagingPreview)
        <dt>{{ __('Saya sudah transfer, kapan Premium aktif?') }}</dt>
        <dd>{{ __('Setelah Admin mencocokkan dana yang benar-benar masuk pada rekening tujuan. Tombol “Saya sudah bayar”, screenshot, atau WhatsApp saja tidak mengaktifkan Premium.') }}</dd>
        @endif
    </dl>
</section>
@endsection
