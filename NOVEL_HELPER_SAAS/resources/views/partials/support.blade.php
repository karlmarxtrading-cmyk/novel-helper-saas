@if(!empty($support))
<section class="card" aria-labelledby="support-h">
    <h2 id="support-h">{{ __(($stagingPreview ?? false) ? 'Bantuan melalui WhatsApp' : 'Bantuan & konfirmasi pembayaran') }}</h2>
    <ul class="plain">
        @foreach($support as $c)
            <li><a href="{{ $c['url'] }}" rel="noopener noreferrer" target="_blank"><strong>{{ $c['name'] }}</strong> · WhatsApp {{ $c['whatsapp'] }}</a></li>
        @endforeach
    </ul>
    <p class="muted">{{ __(($stagingPreview ?? false) ? 'Jangan mengirim kata sandi, kode MFA, atau isi naskah melalui WhatsApp.' : 'Cukup sebutkan ID order. Jangan pernah mengirim kata sandi, kode MFA, atau isi naskah.') }}</p>
</section>
@endif
