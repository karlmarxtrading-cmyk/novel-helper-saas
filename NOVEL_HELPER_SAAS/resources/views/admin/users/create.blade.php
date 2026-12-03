@extends('admin.layout')
@section('title', __('Buat akun'))
@section('admin')
<section class="card narrow">
    <h1>{{ __('Buat akun') }}</h1>
    <form method="POST" action="{{ route('admin.users.store') }}">
        @csrf
        <label for="email">Email</label><input id="email" name="email" type="email" required value="{{ old('email') }}" autocomplete="off">
        <label for="name">{{ __('Nama tampilan') }}</label><input id="name" name="name" required value="{{ old('name') }}" autocomplete="off">
        <label for="role">Role</label>
        <select id="role" name="role">@foreach($roles as $r)<option value="{{ $r }}" @selected($r==='user')>{{ $r }}</option>@endforeach</select>
        <p class="muted">{{ __('Server membuat password sementara acak (hanya hash yang disimpan), menampilkannya sekali, dan mewajibkan penggantian saat login pertama. Akun baru tidak otomatis Premium.') }}</p>
        <button class="btn" type="submit">{{ __('Buat akun') }}</button>
    </form>
</section>
@endsection
