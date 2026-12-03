@extends('admin.layout')
@section('title', __('Antrean Pembayaran'))
@section('admin')
<h1>{{ __('Antrean Pembayaran') }}</h1>
<form method="GET" class="filters"><label>Status <select name="status">
    @foreach(['open','pending_verification','awaiting_transfer','clarification','approved','rejected','cancelled','all'] as $s)<option @selected($status===$s)>{{ $s }}</option>@endforeach
</select></label><button class="btn small">{{ __('Terapkan') }}</button></form>
<table class="table">
    <thead><tr><th>Order</th><th>{{ __('Pelanggan') }}</th><th>{{ __('Metode') }}</th><th>{{ __('Nominal') }}</th><th>Status</th><th>{{ __('Dibuat') }}</th></tr></thead>
    <tbody>
    @forelse($orders as $o)
        <tr><td><a href="{{ route('admin.payments.show', $o) }}">{{ $o->public_id }}</a></td><td>{{ $o->user?->email ?? $o->customer_ref }}</td><td>{{ $o->bank_name }} · {{ $o->account_number }} · {{ $o->recipient_name }}</td><td>{{ $o->formattedAmount() }}</td><td>{{ $o->status }}</td><td>{{ $o->created_at->utc()->format('Y-m-d H:i') }}</td></tr>
    @empty<tr><td colspan="6">{{ __('Tidak ada order.') }}</td></tr>@endforelse
    </tbody>
</table>
{{ $orders->links() }}
@endsection
