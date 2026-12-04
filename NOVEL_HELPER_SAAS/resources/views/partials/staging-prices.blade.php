<div class="price-panel"><p class="eyebrow">Novel Helper Premium</p><h2>{{ __('edition.plan') }}</h2>
<p>{{ __('edition.planBody') }}</p>
<div class="rates">@foreach($methods as $method)<div><span>{{ $method['label'] }}</span><strong>{{ \App\Billing\Money::format($method['amount_minor'], $method['currency'], $method['currency_scale'], app()->getLocale()) }}</strong><small>{{ $plan['duration_days'] }} {{ __('hari') }}</small></div>@endforeach</div>
<p class="availability">{{ __($checkoutOpen ? 'business.offer' : 'business.closed') }}</p></div>
