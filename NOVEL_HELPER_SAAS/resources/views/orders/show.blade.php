@extends('layouts.app')
@section('title', __('Order').' '.$order->public_id)
@section('content')
<h1>{{ __('Order') }} <code data-testid="order-id">{{ $order->public_id }}</code></h1>
<p>Status: <strong data-testid="order-status">{{ __('status.'.$order->status) }}</strong></p>
@if(!empty($order->snapshot['synthetic']))<p class="tag warn">{{ __('Order UJI SINTETIS — jangan transfer uang nyata.') }}</p>@endif
<section class="card">
    <h2>{{ __('Instruksi transfer (dibekukan saat order dibuat)') }}</h2>
    <dl class="kv">
        <dt>{{ __('Paket') }}</dt><dd>{{ $order->plan_name }} · v{{ $order->plan_version }} · {{ $order->duration_days }} {{ __('hari') }}</dd>
        <dt>Bank</dt><dd>{{ $order->bank_name }}</dd>
        <dt>{{ __('Nomor rekening') }}</dt><dd><code id="acct" data-testid="account-number">{{ $order->account_number }}</code> <button type="button" class="btn small ghost" data-copy="#acct">{{ __('Salin nomor rekening') }}</button></dd>
        <dt>{{ __('Nama penerima') }}</dt><dd>{{ $order->recipient_name }}</dd>
        <dt>{{ __('Nominal') }}</dt><dd><strong data-testid="amount">{{ $order->formattedAmount() }}</strong> ({{ $order->currency }})</dd>
        <dt>{{ __('ID order') }}</dt><dd>{{ $order->public_id }}</dd>
    </dl>
    <p class="muted">{{ __(!empty($order->snapshot['synthetic']) ? 'Cocokkan catatan simulasi dengan nominal pesanan. Rekening simulasi tidak dapat menerima dana.' : 'Transfer tepat sesuai nominal dan mata uang. Tidak ada konversi kurs otomatis.') }}</p>
</section>
@if(in_array($order->status, [\App\Models\Order::AWAITING, \App\Models\Order::CLARIFICATION], true))
    @if($order->status === \App\Models\Order::CLARIFICATION && $order->decision_note)
        <p class="notice warn">{{ __('Admin meminta klarifikasi:') }} {{ $order->decision_note }}</p>
    @endif
    <form method="POST" action="{{ route('orders.claim', $order) }}">@csrf<button class="btn" type="submit">{{ __('Saya sudah bayar') }}</button></form>
    <p class="muted">{{ __('Menekan tombol ini hanya memberi tahu Admin. Premium aktif setelah dana dicocokkan.') }}</p>
@elseif($order->status === \App\Models\Order::PENDING)
    <p class="notice">{{ __('Menunggu verifikasi dana oleh Admin. Premium belum aktif.') }}</p>
@elseif($order->status === \App\Models\Order::APPROVED)
    <p class="notice ok">{{ __('Pembayaran terverifikasi. Premium aktif.') }} <a href="{{ route('account') }}">{{ __('Ke akun') }}</a></p>
@elseif($order->status === \App\Models\Order::REJECTED)
    <p class="notice err">{{ __('Order ditolak:') }} {{ $order->decision_note }}</p>
@endif
@if($order->isOpen())
    <form method="POST" action="{{ route('orders.cancel', $order) }}">@csrf<button class="linklike" type="submit">{{ __('Batalkan order ini') }}</button></form>
@endif
@include('partials.request-reference')
@include('partials.support')
@endsection
