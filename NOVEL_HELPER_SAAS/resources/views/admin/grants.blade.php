@extends('admin.layout')
@section('title', __('Riwayat Premium'))
@section('admin')
<h1>{{ __('Riwayat Premium') }}</h1>
<form method="GET" class="filters"><label>Status <select name="status"><option value="">{{ __('Semua') }}</option><option value="active" @selected(request('status')==='active')>active</option><option value="revoked" @selected(request('status')==='revoked')>revoked</option></select></label><button class="btn small">{{ __('Terapkan') }}</button></form>
<table class="table">
    <thead><tr><th>ID</th><th>{{ __('Akun') }}</th><th>{{ __('Sumber') }}</th><th>{{ __('Mulai') }}</th><th>{{ __('Akhir') }}</th><th>Status</th><th>{{ __('Pemberi') }}</th></tr></thead>
    <tbody>
    @foreach($grants as $g)
        <tr><td>{{ $g->id }}</td><td>@if($g->user)<a href="{{ route('admin.users.show', $g->user) }}">{{ $g->user->email }}</a>@else {{ $g->subject_ref }} @endif</td><td>{{ $g->source }}@if($g->order_id) #{{ $g->order_id }}@endif</td><td>{{ $g->starts_at->utc()->format('Y-m-d H:i') }}</td><td>{{ $g->ends_at->utc()->format('Y-m-d H:i') }}</td><td>{{ $g->displayStatus() }}@if($g->revoke_reason) — {{ $g->revoke_reason }}@endif</td><td>{{ $g->granted_by ?? '—' }}</td></tr>
    @endforeach
    </tbody>
</table>
{{ $grants->links() }}
@endsection
