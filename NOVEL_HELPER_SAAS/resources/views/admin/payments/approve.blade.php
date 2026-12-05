<form method="POST" action="{{ route('admin.payments.approve', $order) }}">@csrf
    @if(isset($search))
        <input type="hidden" name="return_to" value="queue">
        @if($orders->currentPage() > 1)<input type="hidden" name="page" value="{{ $orders->currentPage() }}">@endif
        <input type="hidden" name="q" value="{{ $search }}">
        <input type="hidden" name="status" value="{{ $status }}">
    @endif
    <button class="btn" type="submit" aria-label="{{ __('business.approveOrder', ['ref' => $order->public_id]) }}">{{ __('Setujui') }}</button>
</form>
