@if(!empty($support))
<section class="card" aria-labelledby="support-h">
    <h2 id="support-h">{{ __('Bantuan & konfirmasi pembayaran') }}</h2>
    <ul class="plain">
        @foreach($support as $c)
            <li><strong>{{ $c['name'] }}</strong> — WhatsApp {{ $c['whatsapp'] }} — <a href="{{ $c['url'] }}" rel="noopener noreferrer" target="_blank">{{ $c['url'] }}</a></li>
        @endforeach
    </ul>
    <p class="muted">{{ __('Cukup sebutkan ID order. Jangan pernah mengirim kata sandi, kode MFA, atau isi naskah.') }}</p>
</section>
@endif
