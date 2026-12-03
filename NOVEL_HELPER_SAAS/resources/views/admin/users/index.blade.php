@extends('admin.layout')
@section('title', 'Users')
@section('admin')
<div class="row-between"><h1>Users</h1><a class="btn" href="{{ route('admin.users.create') }}">{{ __('Buat akun') }}</a></div>
<form method="GET" class="filters" role="search">
    <label>{{ __('Cari email/nama') }} <input name="q" value="{{ request('q') }}"></label>
    <label>Role <select name="role"><option value="">{{ __('Semua') }}</option>@foreach(\App\Models\User::ROLES as $r)<option @selected(request('role')===$r)>{{ $r }}</option>@endforeach</select></label>
    <label>Status <select name="status"><option value="">{{ __('Semua') }}</option><option @selected(request('status')==='active')>active</option><option @selected(request('status')==='suspended')>suspended</option></select></label>
    <label>{{ __('Akses') }} <select name="premium"><option value="">{{ __('Semua') }}</option><option value="premium" @selected(request('premium')==='premium')>Premium</option><option value="free" @selected(request('premium')==='free')>Free</option></select></label>
    <button class="btn small" type="submit">{{ __('Terapkan') }}</button>
</form>
<table class="table">
    <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>{{ __('Akses efektif') }}</th><th>{{ __('Akhir Premium') }}</th><th>{{ __('Aktivitas') }}</th><th>{{ __('Aksi') }}</th></tr></thead>
    <tbody>
    @foreach($users as $u)
        @php $isPremium = $u->status === 'active' && isset($ends[$u->id]); @endphp
        <tr>
            <td>{{ $u->email }}<br><span class="muted small">{{ $u->name }}</span></td>
            <td>{{ $u->role }}</td>
            <td>{{ $u->status }}</td>
            <td>{{ $isPremium ? 'Premium' : 'Free' }}</td>
            <td>{{ $isPremium ? \Illuminate\Support\Carbon::parse($ends[$u->id])->utc()->format('Y-m-d') : '—' }}</td>
            <td>{{ $u->last_login_at?->utc()->format('Y-m-d') ?? '—' }}</td>
            <td><a href="{{ route('admin.users.show', $u) }}">{{ __('Kelola') }}</a></td>
        </tr>
    @endforeach
    </tbody>
</table>
{{ $users->links() }}
@endsection
