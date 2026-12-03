<section class="card" aria-labelledby="plan-heading">
    <h2 id="plan-heading">{{ $plan['name'] }} · {{ $plan['duration_days'] }} {{ __('hari') }}</h2>
    <p class="notice warn">{{ __('Staging — pembayaran belum tersedia. Jangan melakukan transfer.') }}</p>
    <p>{{ __('Ketiga harga berikut adalah alternatif untuk paket yang sama. Setiap harga ditetapkan dalam mata uangnya sendiri.') }}</p>
    <div class="grid3">
        @foreach($methods as $method)
            <section class="card">
                <h3>{{ $method['label'] }}</h3>
                <p><strong>{{ \App\Billing\Money::format($method['amount_minor'], $method['currency'], $method['currency_scale'], app()->getLocale()) }}</strong> / {{ $plan['duration_days'] }} {{ __('hari') }}</p>
                <p>{{ __('Referensi rekening') }} <br><span>{{ $method['account_number'] }}</span></p>
            </section>
        @endforeach
    </div>
</section>
