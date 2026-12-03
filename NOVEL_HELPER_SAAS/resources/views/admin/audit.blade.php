@extends('admin.layout')
@section('title', 'Audit')
@section('admin')
<h1>Audit</h1>
<p class="muted">{{ __('Hanya baca. Catatan audit tidak dapat diubah atau dihapus melalui panel.') }}</p>
<form method="GET" class="filters"><label>{{ __('Aksi diawali') }} <input name="action" value="{{ request('action') }}"></label><label>{{ __('ID target') }} <input name="target" value="{{ request('target') }}" inputmode="numeric"></label><button class="btn small">{{ __('Terapkan') }}</button></form>
<table class="table">
    <thead><tr><th>{{ __('Waktu (UTC)') }}</th><th>{{ __('Pelaku') }}</th><th>{{ __('Aksi') }}</th><th>Target</th><th>{{ __('Alasan') }}</th><th>Meta</th></tr></thead>
    <tbody>
    @foreach($logs as $l)
        <tr><td>{{ $l->created_at?->utc()->format('Y-m-d H:i:s') }}</td><td>{{ $emails[$l->actor_id] ?? ($l->actor_id ? '#'.$l->actor_id : $l->actor_ref) }}</td><td>{{ $l->action }}</td><td>{{ $emails[$l->target_id] ?? ($l->target_id ? '#'.$l->target_id.' '.$l->target_ref : '—') }}</td><td>{{ $l->reason }}</td><td><code class="small">{{ $l->meta ? json_encode($l->meta) : '' }}</code></td></tr>
    @endforeach
    </tbody>
</table>
{{ $logs->links() }}
@endsection
