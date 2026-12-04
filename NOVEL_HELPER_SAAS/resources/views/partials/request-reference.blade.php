<p class="ref"><span>{{ __('business.ref') }}</span><strong data-testid="order-id">{{ $order->public_id }}</strong></p>
<p><span class="status-pill" data-testid="order-status">{{ __('status.'.$order->status) }}</span></p>
@if($order->isOpen() && empty($order->snapshot['synthetic']))
    <p class="small">{{ __('business.chatHelp') }}</p>
    <div class="wa-links">@foreach($support as $contact)<a href="{{ $order->whatsappUrl($contact) }}" rel="noopener noreferrer" target="_blank">WhatsApp · {{ ucfirst(strtolower($contact['name'])) }} ↗</a>@endforeach</div>
@endif
