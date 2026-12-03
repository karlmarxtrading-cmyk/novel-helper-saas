@extends('admin.layout')
@section('title', $u->email)
@section('admin')
<h1>{{ $u->email }}</h1>
@if(session('one_time_secret'))
    <div class="notice warn" role="alert">
        <strong>{{ __('Password sementara (tampil SEKALI, tidak dapat ditampilkan ulang):') }}</strong>
        <code id="otp" data-testid="one-time-secret">{{ session('one_time_secret') }}</code>
        <button type="button" class="btn small ghost" data-copy="#otp">{{ __('Salin') }}</button>
    </div>
@endif
<section class="card">
    <dl class="kv">
        <dt>{{ __('Nama') }}</dt><dd>{{ $u->name }}</dd>
        <dt>Role</dt><dd data-testid="role">{{ $u->role }}</dd>
        <dt>Status</dt><dd data-testid="status">{{ $u->status }}</dd>
        <dt>{{ __('Akses efektif') }}</dt><dd data-testid="tier">{{ $tier === 'premium' ? 'Premium' : 'Free' }}</dd>
        <dt>{{ __('Akhir Premium') }}</dt><dd>{{ $endsAt?->utc()->format('Y-m-d H:i') ?? '—' }}</dd>
        <dt>Email</dt><dd>{{ $u->hasVerifiedEmail() ? __('terverifikasi') : __('belum terverifikasi') }}</dd>
        <dt>{{ __('Wajib ganti password') }}</dt><dd>{{ $u->must_change_password ? __('ya') : __('tidak') }}</dd>
        <dt>{{ __('Sesi aktif') }}</dt><dd>{{ $sessions }}</dd>
        <dt>MFA</dt><dd>{{ $u->hasMfa() ? __('aktif') : '—' }}</dd>
        @if($u->isStaff())<dt>{{ __('Izin uji studio') }}</dt><dd>{{ $u->staff_studio_access_until?->utc()->format('Y-m-d H:i') ?? '—' }}</dd>@endif
    </dl>
</section>
@php
    $self = $actor->id === $u->id;
    $canManage = !$self && ($actor->isOwner() || !$u->isStaff());
@endphp
<section class="card">
    <h2>{{ __('Aksi') }}</h2>
    @if($self)<p class="muted">{{ __('Aksi staf tidak dapat diterapkan pada akun Anda sendiri.') }}</p>@endif
    <ul class="actions">
        @if($orders->firstWhere(fn($o) => $o->isOpen()))
            <li><a href="{{ route('admin.payments.show', $orders->firstWhere(fn($o) => $o->isOpen())) }}">{{ __('Approve Premium (periksa order)') }}</a></li>
        @endif
        @if($canManage)
            <li><a href="{{ route('admin.users.confirm', [$u, 'reset']) }}">{{ __('Reset password') }}</a></li>
            @if($u->status === 'active')
                <li><a href="{{ route('admin.users.confirm', [$u, 'suspend']) }}">{{ __('Suspend akun dan cabut Premium') }}</a></li>
            @else
                <li><a href="{{ route('admin.users.confirm', [$u, 'unsuspend']) }}">Unsuspend</a></li>
            @endif
            @if($actor->isOwner())
                <li><a href="{{ route('admin.users.confirm', [$u, 'role']) }}">{{ __('Ubah role') }}</a></li>
                <li><a href="{{ route('admin.users.confirm', [$u, 'revoke']) }}">{{ __('Cabut Premium') }}</a></li>
                <li><a href="{{ route('admin.users.confirm', [$u, 'grant']) }}">{{ __('Beri Premium (keputusan Owner)') }}</a></li>
            @endif
            <li><a class="danger" href="{{ route('admin.users.confirm', [$u, 'delete']) }}">Hard delete</a></li>
        @endif
        @if($actor->isOwner() && $u->isStaff())
            <li><a href="{{ route('admin.users.confirm', [$u, 'studio']) }}">{{ __('Izin uji studio staf') }}</a></li>
        @endif
    </ul>
</section>
<section class="card">
    <h2>{{ __('Riwayat Premium') }}</h2>
    <table class="table"><thead><tr><th>ID</th><th>{{ __('Sumber') }}</th><th>{{ __('Mulai') }}</th><th>{{ __('Akhir') }}</th><th>Status</th></tr></thead><tbody>
    @forelse($grants as $g)
        <tr><td>{{ $g->id }}</td><td>{{ $g->source }}</td><td>{{ $g->starts_at->utc()->format('Y-m-d H:i') }}</td><td>{{ $g->ends_at->utc()->format('Y-m-d H:i') }}</td><td>{{ $g->displayStatus() }} @if($g->revoke_reason)<span class="muted small">— {{ $g->revoke_reason }}</span>@endif</td></tr>
    @empty<tr><td colspan="5">—</td></tr>@endforelse
    </tbody></table>
    <h2>{{ __('Order') }}</h2>
    <table class="table"><tbody>
    @forelse($orders as $o)
        <tr><td><a href="{{ route('admin.payments.show', $o) }}">{{ $o->public_id }}</a></td><td>{{ $o->formattedAmount() }}</td><td>{{ $o->status }}</td></tr>
    @empty<tr><td>—</td></tr>@endforelse
    </tbody></table>
</section>
@endsection
