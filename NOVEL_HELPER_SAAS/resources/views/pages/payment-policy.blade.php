@extends('layouts.app')
@section('title', __('Kebijakan pembayaran'))
@section('content')
<h1>{{ __('Kebijakan pembayaran') }}</h1>
<section class="card">
    @if($stagingPreview)
        <p class="notice warn">{{ __('Staging — pembayaran belum tersedia. Jangan melakukan transfer.') }}</p>
    @else
    <ol>
        <li>{{ __('Pilih satu metode transfer. Server membuat order unik dengan snapshot paket, durasi, nominal, mata uang, rekening dan penerima SEBELUM Anda mentransfer.') }}</li>
        <li>{{ __('Transfer tepat sesuai nominal dan mata uang order. Tidak ada konversi kurs otomatis.') }}</li>
        <li>{{ __('Tekan “Saya sudah bayar”. Status menjadi menunggu verifikasi; Premium belum aktif.') }}</li>
        <li>{{ __('Admin mencocokkan mutasi dana pada rekening tujuan. Bila cocok, Premium aktif sejak persetujuan atau sejak akhir masa aktif Anda bila diperpanjang, sehingga sisa masa tidak hilang.') }}</li>
        <li>{{ __('Bila nominal, mata uang, atau rekening tidak cocok, order diminta klarifikasi atau ditolak.') }}</li>
    </ol>
    <p><strong>{{ __('Refund, biaya transfer, pajak, SLA verifikasi:') }}</strong> {{ __('BELUM DITETAPKAN') }}</p>
    <p><strong>{{ __('Status pembayaran:') }}</strong> {{ config('novel_helper.payments_enabled') ? __('dibuka') : __('belum dibuka') }}</p>
    @endif
</section>
@include('partials.support')
@endsection
