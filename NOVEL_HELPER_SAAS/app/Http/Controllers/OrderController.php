<?php

namespace App\Http\Controllers;

use App\Billing\PaymentConfig;
use App\Billing\PaymentService;
use App\Models\Order;
use Illuminate\Http\Request;

class OrderController extends Controller
{
    public function __construct(private PaymentService $payments, private PaymentConfig $config) {}

    public function index(Request $request)
    {
        return view('orders.index', ['orders' => Order::query()->where('user_id', $request->user()->id)->latest()->get()]);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'method' => ['required', 'string', 'max:64'],
            'idempotency_key' => ['required', 'string', 'max:64'],
            'accept_terms' => ['accepted'],
        ]);
        $order = $this->payments->createOrder($request->user(), $data['method'], $data['idempotency_key']);

        return $request->input('return_to') === 'upgrade' ? redirect()->route('upgrade') : redirect()->route('orders.show', $order);
    }

    public function show(Request $request, Order $order)
    {
        $this->own($request, $order);

        return view('orders.show', ['order' => $order, 'support' => $this->config->supportContacts()]);
    }

    public function claim(Request $request, Order $order)
    {
        $this->own($request, $order);
        $this->payments->claim($request->user(), $order);

        return ($request->input('return_to') === 'upgrade' ? redirect()->route('upgrade') : redirect()->route('orders.show', $order))->with('status', __('Terima kasih. Status: menunggu verifikasi dana oleh Admin. Premium BELUM aktif sampai dana dicocokkan.'));
    }

    public function cancel(Request $request, Order $order)
    {
        $this->own($request, $order);
        $this->payments->cancel($request->user(), $order);

        return redirect()->route('upgrade')->with('status', __('Order dibatalkan.'));
    }

    /** Orders of account A are invisible to account B, even with the URL (404, not 403). */
    private function own(Request $request, Order $order): void
    {
        abort_unless($order->user_id !== null && $order->user_id === $request->user()->id, 404);
    }
}
