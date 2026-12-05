@extends('admin.layout')
@section('title', __('business.queue'))
@section('admin')
<header class="desk-heading"><p class="eyebrow">Novel Helper · Admin</p><h1>{{ __('business.queue') }}</h1></header>
<form method="GET" class="filters review-filters">
    <label>{{ __('business.search') }}<input name="q" type="search" value="{{ $search }}" maxlength="120" placeholder="{{ __('business.searchHint') }}"></label>
    <label>Status<select name="status">@foreach($filters as $s)<option value="{{ $s }}" @selected($status === $s)>{{ __($s === 'open' || $s === 'all' ? 'business.'.$s : 'status.'.$s) }}</option>@endforeach</select></label>
    <button class="btn">{{ __('Terapkan') }}</button><a href="{{ route('admin.payments.index') }}">{{ __('business.reset') }}</a>
</form>
<p class="notice">{{ __('business.manualNotice') }}</p>
<div class="queue-table" tabindex="0" aria-label="{{ __('business.queue') }}"><table role="table">
    <thead><tr><th>{{ __('business.ref') }}</th><th>{{ __('Pelanggan') }}</th><th>{{ __('Metode') }}</th><th>{{ __('Nominal') }}</th><th>Status</th><th>{{ __('Dibuat') }}</th><th>{{ __('business.actions') }}</th></tr></thead>
    <tbody>@forelse($orders as $o)
        <tr><td><span class="queue-label" aria-hidden="true">{{ __('business.ref') }}</span><a class="table-ref" href="{{ route('admin.payments.show', $o) }}">{{ $o->public_id }}</a></td>
        <td><span class="queue-label" aria-hidden="true">{{ __('Pelanggan') }}</span><strong>{{ $o->user?->name }}</strong><small>{{ $o->user?->email ?? $o->customer_ref }}</small></td>
        <td><span class="queue-label" aria-hidden="true">{{ __('Metode') }}</span>{{ $o->bank_name }}<small>{{ $o->recipient_name }}</small></td><td><span class="queue-label" aria-hidden="true">{{ __('Nominal') }}</span>{{ $o->formattedAmount() }}</td>
        <td><span class="queue-label" aria-hidden="true">Status</span><span class="status-pill">{{ __('status.'.$o->status) }}</span></td><td><span class="queue-label" aria-hidden="true">{{ __('Dibuat') }}</span>{{ $o->created_at->utc()->format('d M Y') }}<small>{{ $o->created_at->utc()->format('H:i') }} UTC</small></td>
        <td><span class="queue-label" aria-hidden="true">{{ __('business.actions') }}</span>@if($o->isOpen())<div class="row-actions" data-reference="{{ $o->public_id }}" data-payment="{{ $o->formattedAmount() }} · {{ $o->bank_name }} · {{ $o->account_number }} · {{ $o->recipient_name }}">
            @if($o->canApproveManually() && $o->user?->isActive() && $o->user_id !== auth()->id())
                @include('admin.payments.approve', ['order' => $o])
            @endif
            <button type="button" data-review="reject" data-action="{{ route('admin.payments.reject',$o) }}">{{ __('Tolak') }}</button></div>@else — @endif</td></tr>
    @empty<tr><td colspan="7">{{ __('business.noResults') }}</td></tr>@endforelse</tbody>
</table></div>
{{ $orders->links() }}
<dialog class="review-dialog" id="review-reject" aria-labelledby="title-reject">
    <h2 id="title-reject">{{ __('business.rejectTitle') }}</h2>
    <p class="review-context"></p>
    <form method="POST" class="decision-form">@csrf
        <input type="hidden" name="return_to" value="queue"><input type="hidden" name="q" value="{{ $search }}"><input type="hidden" name="status" value="{{ $status }}">
        <label>{{ __('Pesan untuk pelanggan') }}<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
        <div class="button-row"><button type="submit" class="btn">{{ __('Tolak') }}</button>
        <button type="button" class="btn ghost" data-dismiss>{{ __('edition.close') }}</button></div>
    </form>
</dialog>
@endsection
