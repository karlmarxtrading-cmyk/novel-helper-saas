@if(!empty($support))
<section class="contacts" aria-labelledby="support-h"><div><h2 id="support-h">{{ __('Bantuan melalui WhatsApp') }}</h2><p>{{ __('edition.support') }}</p></div>
<ul>@foreach($support as $c)<li><a href="{{ $c['url'] }}" rel="noopener noreferrer" target="_blank">{{ ucfirst(strtolower($c['name'])) }} <span> {{ $c['whatsapp'] }} ↗</span></a></li>@endforeach</ul></section>
@endif
