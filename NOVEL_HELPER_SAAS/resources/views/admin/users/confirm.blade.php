@extends('admin.layout')
@section('title', __('Konfirmasi'))
@section('admin')
<section class="card modal-like" role="dialog" aria-labelledby="confirm-h" aria-modal="false">
@php $titles = ['reset' => __('Reset password sementara'), 'suspend' => __('Suspend akun dan cabut Premium'), 'unsuspend' => __('Aktifkan kembali akun (tetap Free)'), 'role' => __('Ubah role'), 'revoke' => __('Cabut Premium'), 'grant' => __('Beri Premium (keputusan Owner)'), 'studio' => __('Izin uji studio staf'), 'delete' => __('Hard delete — Permanen, tidak dapat dibatalkan')]; @endphp
    <h1 id="confirm-h">{{ $titles[$action] }}</h1>
    <dl class="kv">
        <dt>{{ __('Akun') }}</dt><dd>{{ $u->email }} ({{ $u->name }})</dd>
        <dt>Role / Status</dt><dd>{{ $u->role }} / {{ $u->status }}</dd>
        <dt>{{ __('Akses') }}</dt><dd>{{ $tier === 'premium' ? 'Premium' : 'Free' }} @if($endsAt) — {{ __('akhir') }} {{ $endsAt->utc()->format('Y-m-d H:i') }} UTC @endif</dd>
        <dt>{{ __('Grant terbuka') }}</dt><dd>{{ $openGrants }}</dd>
        <dt>{{ __('Order') }}</dt><dd>{{ $orders }}</dd>
        <dt>{{ __('Sesi aktif') }}</dt><dd>{{ $sessions }}</dd>
    </dl>

    @switch($action)
    @case('reset')
        <p>{{ __('Membuat password sementara baru (tampil sekali), mewajibkan penggantian saat login, dan mengakhiri semua sesi akun ini.') }}</p>
        <form method="POST" action="{{ route('admin.users.reset', $u) }}">@csrf<button class="btn" type="submit">{{ __('Reset password') }}</button></form>
        @break
    @case('suspend')
        <p class="notice warn">{{ __('Akibat: status menjadi suspended, SEMUA grant Premium aktif/terjadwal dicabut permanen (sisa masa berbayar hilang), akses efektif Free, seluruh sesi diakhiri, akun tidak dapat masuk. Riwayat order dan settlement tidak diubah. Unsuspend nanti TIDAK memulihkan Premium.') }}</p>
        <form method="POST" action="{{ route('admin.users.suspend', $u) }}">@csrf
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <label class="radio"><input type="checkbox" name="confirm" value="1" required> {{ __('Saya memahami akibatnya.') }}</label>
            <button class="btn danger" type="submit">{{ __('Suspend akun dan cabut Premium') }}</button></form>
        @break
    @case('unsuspend')
        <p>{{ __('Status kembali active, tetapi akses tetap Free. Premium lama tidak aktif kembali. Pemulihan Premium hanya lewat keputusan Owner yang terpisah dan tercatat.') }}</p>
        <form method="POST" action="{{ route('admin.users.unsuspend', $u) }}">@csrf
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <label class="radio"><input type="checkbox" name="confirm" value="1" required> {{ __('Saya memahami akses tetap Free.') }}</label>
            <button class="btn" type="submit">Unsuspend</button></form>
        @break
    @case('role')
        <p>{{ __('Hanya Owner. Owner aktif terakhir tidak dapat diturunkan. Perubahan role mengakhiri semua sesi akun ini.') }}</p>
        <form method="POST" action="{{ route('admin.users.role', $u) }}">@csrf
            <label for="role">Role</label><select id="role" name="role">@foreach(\App\Models\User::ROLES as $r)<option @selected($u->role===$r)>{{ $r }}</option>@endforeach</select>
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <button class="btn" type="submit">{{ __('Ubah role') }}</button></form>
        @break
    @case('revoke')
        <p class="notice warn">{{ __('Mencabut semua grant Premium aktif/terjadwal. Order, settlement dan riwayat tetap ada.') }}</p>
        <form method="POST" action="{{ route('admin.users.revoke', $u) }}">@csrf
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <label class="radio"><input type="checkbox" name="confirm" value="1" required> {{ __('Saya memahami akibatnya.') }}</label>
            <button class="btn danger" type="submit">{{ __('Cabut Premium') }}</button></form>
        @break
    @case('grant')
        <p>{{ __('Keputusan Owner yang tercatat (mis. kompensasi). Tidak membuat order maupun settlement. Dimulai dari akhir masa Premium aktif bila ada.') }}</p>
        <form method="POST" action="{{ route('admin.users.grant', $u) }}">@csrf
            <label for="days">{{ __('Jumlah hari') }}</label><input id="days" name="days" type="number" min="1" max="3660" required>
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <label class="radio"><input type="checkbox" name="confirm" value="1" required> {{ __('Ini keputusan saya sebagai Owner.') }}</label>
            <button class="btn" type="submit">{{ __('Beri Premium') }}</button></form>
        @break
    @case('studio')
        <p>{{ __('Izin operasional eksplisit (maks. 30 hari) bagi staf untuk membuka studio, tercatat di audit. 0 = cabut izin.') }}</p>
        <form method="POST" action="{{ route('admin.users.studio', $u) }}">@csrf
            <label for="days">{{ __('Jumlah hari (0–30)') }}</label><input id="days" name="days" type="number" min="0" max="30" required>
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <button class="btn" type="submit">{{ __('Simpan') }}</button></form>
        @break
    @case('delete')
        <p class="notice err"><strong>{{ __('Permanen—tidak dapat dibatalkan.') }}</strong> {{ __('Dihapus dari server: akun, sesi, token reset. Dipertahankan dengan pseudonim: order, settlement, riwayat grant, dan audit (kewajiban retensi). TIDAK dapat dihapus: naskah, Notes dan cadangan .novelproject di perangkat pengguna. Pemulihan hanya lewat backup database yang sah atau pendaftaran baru.') }}</p>
        <form method="POST" action="{{ route('admin.users.delete', $u) }}" autocomplete="off">@csrf
            <label for="typed_email">{{ __('Ketik ulang email akun target') }}</label><input id="typed_email" name="typed_email" required autocomplete="off">
            <label for="reason">{{ __('Alasan (wajib)') }}</label><textarea id="reason" name="reason" required minlength="5"></textarea>
            <label class="radio"><input type="checkbox" name="understand" value="1" required> {{ __('Saya memahami ini permanen.') }}</label>
            <label for="password">{{ __('Kata sandi Anda') }}</label><input id="password" name="password" type="password" required autocomplete="current-password">
            <label for="code">{{ __('Kode MFA') }}</label><input id="code" name="code" inputmode="numeric" required autocomplete="one-time-code">
            <button class="btn danger" type="submit">{{ __('Hapus permanen') }}</button></form>
        @break
    @endswitch
    <p><a href="{{ route('admin.users.show', $u) }}">{{ __('Batal') }}</a></p>
</section>
@endsection
