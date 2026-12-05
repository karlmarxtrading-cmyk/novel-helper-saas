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
</section>
@endif
@if($order->grant)
<section class="card">
    @if($order->approval_mode === \App\Models\Order::MANUAL_APPROVAL)
        <p>{{ __('business.manualDecision') }} · {{ $order->decided_at?->utc()->format('Y-m-d H:i') }} UTC</p>
    @endif
    <p>Grant #{{ $order->grant->id }}: {{ $order->grant->starts_at->utc()->format('Y-m-d H:i') }} → {{ $order->grant->ends_at->utc()->format('Y-m-d H:i') }} ({{ $order->grant->displayStatus() }})</p>
</section>
@endif
@if($order->isOpen())
@if($order->canApproveManually() && $order->user?->isActive() && $order->user_id !== auth()->id())
<section class="card">
    <p>{{ __('business.manualNotice') }}</p>
    @include('admin.payments.approve')
</section>
@endif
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
