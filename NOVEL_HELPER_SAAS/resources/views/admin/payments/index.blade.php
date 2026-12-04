@extends('admin.layout')
@section('title', __('business.queue'))
@section('admin')
<header class="desk-heading"><p class="eyebrow">Novel Helper · Admin</p><h1>{{ __('business.queue') }}</h1></header>
<form method="GET" class="filters review-filters">
    <label>{{ __('business.search') }}<input name="q" type="search" value="{{ $search }}" maxlength="120" placeholder="{{ __('business.searchHint') }}"></label>
    <label>Status<select name="status">@foreach($filters as $s)<option value="{{ $s }}" @selected($status === $s)>{{ __($s === 'open' || $s === 'all' ? 'business.'.$s : 'status.'.$s) }}</option>@endforeach</select></label>
    <button class="btn">{{ __('Terapkan') }}</button><a href="{{ route('admin.payments.index') }}">{{ __('business.reset') }}</a>
</form>
<div class="queue-table" tabindex="0" aria-label="{{ __('business.queue') }}"><table>
    <thead><tr><th>{{ __('business.ref') }}</th><th>{{ __('Pelanggan') }}</th><th>{{ __('Metode') }}</th><th>{{ __('Nominal') }}</th><th>Status</th><th>{{ __('Dibuat') }}</th><th>{{ __('business.actions') }}</th></tr></thead>
    <tbody>@forelse($orders as $o)
        <tr><td><a class="table-ref" href="{{ route('admin.payments.show', $o) }}">{{ $o->public_id }}</a></td>
        <td><strong>{{ $o->user?->name }}</strong><small>{{ $o->user?->email ?? $o->customer_ref }}</small></td>
        <td>{{ $o->bank_name }}<small>{{ $o->recipient_name }}</small></td><td>{{ $o->formattedAmount() }}</td>
        <td><span class="status-pill">{{ __('status.'.$o->status) }}</span></td><td>{{ $o->created_at->utc()->format('d M Y') }}<small>{{ $o->created_at->utc()->format('H:i') }} UTC</small></td>
        <td>@if($o->isOpen())<div class="row-actions" data-reference="{{ $o->public_id }}" data-payment="{{ $o->formattedAmount() }} · {{ $o->bank_name }} · {{ $o->account_number }} · {{ $o->recipient_name }}" data-is-trial="{{ empty($o->snapshot['synthetic']) ? '0' : '1' }}">
            <button type="button" data-review="approve" data-action="{{ route('admin.payments.approve',$o) }}">{{ __('Setujui') }}</button>
            <button type="button" data-review="reject" data-action="{{ route('admin.payments.reject',$o) }}">{{ __('Tolak') }}</button></div>@else — @endif</td></tr>
    @empty<tr><td colspan="7">{{ __('business.noResults') }}</td></tr>@endforelse</tbody>
</table></div>
{{ $orders->links() }}
@foreach(['approve','reject'] as $decision)
<dialog class="review-dialog" id="review-{{ $decision }}" aria-labelledby="title-{{ $decision }}">
    <h2 id="title-{{ $decision }}">{{ $decision === 'approve' ? __('business.approveTitle') : __('business.rejectTitle') }}</h2>
    <p class="review-context"></p>
    <form method="POST" class="decision-form">@csrf
        <input type="hidden" name="return_to" value="queue"><input type="hidden" name="q" value="{{ $search }}"><input type="hidden" name="status" value="{{ $status }}">
        @if($decision === 'approve')
            <label>{{ __('ID transaksi pada mutasi bank') }}<input name="bank_reference" maxlength="128" minlength="4" required></label>
            <div class="grid2"><label>{{ __('Nominal diterima') }}<input name="amount" inputmode="decimal" required></label>
            <label>{{ __('Mata uang diterima') }}<select name="currency" required><option value="">—</option><option>IDR</option><option>NZD</option></select></label></div>
            <label>{{ __('Waktu dana masuk (UTC)') }}<input type="datetime-local" name="received_at" required></label>
            <label class="radio"><input name="account_checked" value="1" type="checkbox" required>
            <span data-real>{{ __('business.confirmFunds') }}</span><span data-trial hidden>{{ __('Saya telah mencocokkan transaksi sintetis untuk pesanan ini.') }}</span></label>
        @else
            <label>{{ __('Pesan untuk pelanggan') }}<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
        @endif
        <div class="button-row"><button type="submit" class="btn">{{ $decision === 'approve' ? __('Setujui') : __('Tolak') }}</button>
        <button type="button" class="btn ghost" data-dismiss>{{ __('edition.close') }}</button></div>
    </form>
</dialog>
@endforeach
@endsection
