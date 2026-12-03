@extends('layouts.app')
@section('title', __('Ketentuan'))
@section('content')
<h1>{{ __('Ketentuan layanan') }}</h1>
<p class="notice warn">{{ __('DRAF — belum disahkan. Bagian bertanda BELUM DITETAPKAN menunggu keputusan Owner (identitas usaha, refund, biaya/pajak, durasi, kebijakan offline). Halaman ini tidak boleh dianggap final sebelum disahkan.') }}</p>
<section class="card">
    <h2>1. {{ __('Akun') }}</h2>
    <p>{{ __('Masuk memakai email dan kata sandi. Pendaftaran publik selalu membuat akun pengguna biasa.') }}</p>
    <h2>2. {{ __('Premium') }}</h2>
    <p>{{ __('Premium memberi hak membuka dan memperbarui editor Novel Helper secara online selama masa aktif, dihitung dengan waktu server (UTC). Durasi:') }} <strong>{{ $plan['duration_days'] ? $plan['duration_days'].' '.__('hari') : __('BELUM DITETAPKAN') }}</strong>.</p>
    <h2>3. {{ __('Suspend') }}</h2>
    <p>{{ __('Bila akun disuspend oleh pengelola, seluruh masa Premium yang berjalan atau terjadwal dicabut, akses menjadi Free, dan akun tidak dapat masuk. Bila akun diaktifkan kembali, akses tetap Free; pemulihan Premium hanya melalui keputusan Owner yang tercatat. Anda dapat meminta penjelasan atau banding melalui halaman Bantuan.') }}</p>
    <h2>4. {{ __('Salinan offline') }}</h2>
    <p>{{ __('Editor dapat menyimpan salinan aplikasinya di perangkat agar bisa dipakai tanpa jaringan. Server dapat menolak pengiriman dan pembaruan baru setelah Premium berakhir atau akun disuspend, tetapi tidak dapat menarik kembali salinan yang sudah tersimpan di perangkat. Kebijakan penggunaan salinan offline setelah masa Premium berakhir:') }} <strong>{{ __('BELUM DITETAPKAN (keputusan D04)') }}</strong>.</p>
    <h2>5. {{ __('Hapus akun') }}</h2>
    <p>{{ __('Penghapusan akun menghapus akun dan sesi dari server. Catatan keuangan dan audit yang wajib disimpan dipertahankan tanpa identitas langsung. Naskah dan cadangan di perangkat Anda tidak dapat dihapus oleh server.') }}</p>
    <h2>6. {{ __('Refund, biaya, pajak, identitas usaha') }}</h2>
    <p><strong>{{ __('BELUM DITETAPKAN') }}</strong></p>
</section>
@endsection
