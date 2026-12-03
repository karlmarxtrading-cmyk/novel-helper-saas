@extends('admin.layout')
@section('title', 'Order '.$order->public_id)
@section('admin')
<h1>Order <code>{{ $order->public_id }}</code></h1>
<section class="card">
    <dl class="kv">
        <dt>{{ __('Pelanggan') }}</dt><dd>{{ $order->user?->email ?? $order->customer_ref }} @if($order->user) ({{ $order->user->status }}) @endif</dd>
        <dt>Status</dt><dd data-testid="order-status">{{ $order->status }}</dd>
        <dt>{{ __('Snapshot paket') }}</dt><dd>{{ $order->plan_name }} v{{ $order->plan_version }} · {{ $order->duration_days }} {{ __('hari') }}</dd>
        <dt>{{ __('Rekening tujuan') }}</dt><dd>{{ $order->bank_name }} · <code>{{ $order->account_number }}</code> · {{ $order->recipient_name }}</dd>
        <dt>{{ __('Nominal') }}</dt><dd><strong>{{ $order->formattedAmount() }}</strong></dd>
        <dt>{{ __('Profil') }}</dt><dd>{{ $order->payment_profile }} @if(!empty($order->snapshot['synthetic']))<span class="tag warn">SYNTHETIC</span>@endif</dd>
        <dt>{{ __('Diklaim pelanggan') }}</dt><dd>{{ $order->claimed_at?->utc()->format('Y-m-d H:i') ?? '—' }}</dd>
        <dt>{{ __('Dibuat') }}</dt><dd>{{ $order->created_at->utc()->format('Y-m-d H:i') }} UTC</dd>
        @if($order->decision_note)<dt>{{ __('Catatan') }}</dt><dd>{{ $order->decision_note }}</dd>@endif
    </dl>
</section>
@if($order->settlement)
<section class="card"><h2>Settlement</h2>
    <p>{{ $order->settlement->bank_reference }} · {{ \App\Billing\Money::format($order->settlement->amount_minor, $order->settlement->currency, $order->currency_scale) }} · {{ $order->settlement->received_at->utc()->format('Y-m-d H:i') }} UTC</p>
    @if($order->grant)<p>Grant #{{ $order->grant->id }}: {{ $order->grant->starts_at->utc()->format('Y-m-d H:i') }} → {{ $order->grant->ends_at->utc()->format('Y-m-d H:i') }} ({{ $order->grant->displayStatus() }})</p>@endif
</section>
@endif
@if($order->isOpen())
<section class="card">
    <h2>{{ __(!empty($order->snapshot['synthetic']) ? 'Simulasikan pencocokan transaksi' : 'Setujui — hanya setelah dana benar-benar masuk') }}</h2>
    <p class="notice warn">{{ __(!empty($order->snapshot['synthetic']) ? 'Cocokkan catatan simulasi dengan nominal pesanan. Rekening simulasi tidak dapat menerima dana.' : 'Screenshot, WhatsApp atau klik “Saya sudah bayar” BUKAN bukti. Buka mutasi rekening tujuan di atas dan cocokkan nominal, mata uang, dan identitas transaksi.') }}</p>
    <form method="POST" action="{{ route('admin.payments.approve', $order) }}">@csrf
        <label for="bank_reference">{{ __('ID transaksi pada mutasi bank') }}</label><input id="bank_reference" name="bank_reference" required>
        <label for="amount">{{ __('Nominal diterima') }} ({{ $order->currency }}, {{ __('contoh') }} {{ $order->currency_scale ? number_format($order->amount_minor / (10 ** $order->currency_scale), $order->currency_scale, '.', '') : $order->amount_minor }})</label><input id="amount" name="amount" required inputmode="decimal">
        <label for="currency">{{ __('Mata uang diterima') }}</label><input id="currency" name="currency" required maxlength="3" value="">
        <label for="received_at">{{ __('Waktu dana masuk (UTC)') }}</label><input id="received_at" name="received_at" type="datetime-local" required>
        <label for="note">{{ __('Catatan (opsional)') }}</label><input id="note" name="note">
        <label class="radio"><input type="checkbox" name="account_checked" value="1" required> {{ __(!empty($order->snapshot['synthetic']) ? 'Saya telah mencocokkan transaksi sintetis untuk pesanan ini.' : 'Saya telah memeriksa mutasi rekening :a (:r) dan dana tersebut benar-benar masuk.', ['a' => $order->account_number, 'r' => $order->recipient_name]) }}</label>
        <button class="btn" type="submit">{{ __('Setujui') }}</button>
    </form>
</section>
<section class="card grid2">
    <form method="POST" action="{{ route('admin.payments.clarify', $order) }}">@csrf
        <h2>{{ __('Minta klarifikasi') }}</h2><label for="clarify_reason">{{ __('Pesan untuk pelanggan') }}</label><textarea id="clarify_reason" name="reason" required minlength="5"></textarea>
        <button class="btn ghost" type="submit">{{ __('Minta klarifikasi') }}</button></form>
    <form method="POST" action="{{ route('admin.payments.reject', $order) }}">@csrf
        <h2>{{ __('Tolak') }}</h2><label for="reject_reason">{{ __('Alasan') }}</label><textarea id="reject_reason" name="reason" required minlength="5"></textarea>
        <button class="btn danger" type="submit">{{ __('Tolak') }}</button></form>
</section>
@endif
@endsection
