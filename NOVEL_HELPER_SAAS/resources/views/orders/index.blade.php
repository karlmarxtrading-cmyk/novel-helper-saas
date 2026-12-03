@extends('layouts.app')
@section('title', __('Riwayat order'))
@section('content')
<h1>{{ __('Riwayat order') }}</h1>
<table class="table">
    <thead><tr><th>ID</th><th>{{ __('Metode') }}</th><th>{{ __('Nominal') }}</th><th>Status</th><th>{{ __('Dibuat') }}</th></tr></thead>
    <tbody>
    @forelse($orders as $o)
        <tr><td><a href="{{ route('orders.show', $o) }}">{{ $o->public_id }}</a></td><td>{{ $o->bank_name }} — {{ $o->recipient_name }}</td><td>{{ $o->formattedAmount() }}</td><td>{{ __('status.'.$o->status) }}</td><td>{{ $o->created_at->utc()->format('Y-m-d H:i') }} UTC</td></tr>
    @empty
        <tr><td colspan="5">{{ __('Belum ada order.') }}</td></tr>
    @endforelse
    </tbody>
</table>
@endsection
