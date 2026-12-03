<?php

namespace App\Http\Controllers\Admin;

use App\Billing\PaymentService;
use App\Http\Controllers\Controller;
use App\Models\Order;
use Illuminate\Http\Request;

class AdminPaymentController extends Controller
{
    public function __construct(private PaymentService $payments) {}

    public function index(Request $request)
    {
        $status = $request->query('status', 'open');
        $orders = Order::query()->with('user')->latest('id')
            ->when($status === 'open', fn ($q) => $q->whereIn('status', Order::OPEN))
            ->when($status !== 'open' && $status !== 'all', fn ($q) => $q->where('status', $status))
            ->paginate(50)->withQueryString();

        return view('admin.payments.index', ['orders' => $orders, 'status' => $status]);
    }

    public function show(Order $order)
    {
        return view('admin.payments.show', ['order' => $order->load('user', 'settlement', 'grant')]);
    }

    public function approve(Request $request, Order $order)
    {
        $data = $request->validate([
            'bank_reference' => ['required', 'string', 'max:128'],
            'amount' => ['required', 'string', 'max:32'],
            'currency' => ['required', 'string', 'size:3'],
            'received_at' => ['required', 'date'],
            'account_checked' => ['accepted'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);
        $result = $this->payments->approve($request->user(), $order->id, $data + ['account_checked' => true]);

        return redirect()->route('admin.payments.show', $order)->with('status', $result['changed']
            ? __('Disetujui. Premium aktif sampai :end (UTC).', ['end' => $result['grant']->ends_at->utc()->format('Y-m-d H:i')])
            : __('Order ini sudah disetujui sebelumnya; tidak ada perubahan.'));
    }

    public function reject(Request $request, Order $order)
    {
        $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $this->payments->reject($request->user(), $order->id, $request->input('reason'));

        return redirect()->route('admin.payments.show', $order)->with('status', __('Order ditolak.'));
    }

    public function clarify(Request $request, Order $order)
    {
        $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $this->payments->clarify($request->user(), $order->id, $request->input('reason'));

        return redirect()->route('admin.payments.show', $order)->with('status', __('Permintaan klarifikasi dicatat.'));
    }
}
