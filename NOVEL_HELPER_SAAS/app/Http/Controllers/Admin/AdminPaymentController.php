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
        $filters = ['open', ...Order::OPEN, Order::APPROVED, Order::REJECTED, Order::CANCELLED, 'all'];
        $status = $request->string('status', 'open')->toString();
        $status = in_array($status, $filters, true) ? $status : 'open';
        $search = mb_substr(trim($request->string('q')->toString()), 0, 120);
        $orders = Order::query()->forReview($request->user())->with('user')->latest('id')
            ->when($status === 'open', fn ($q) => $q->whereIn('status', Order::OPEN))
            ->when(! in_array($status, ['open', 'all'], true), fn ($q) => $q->where('status', $status))
            ->when($search !== '', function ($q) use ($search) {
                $like = '%'.$search.'%';
                $q->where(fn ($match) => $match->where('public_id', 'like', $like)
                    ->orWhereHas('user', fn ($u) => $u->where('email', 'like', $like)->orWhere('name', 'like', $like)));
            })->paginate(25)->withQueryString();

        return view('admin.payments.index', compact('orders', 'status', 'search', 'filters'));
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

        return $this->afterDecision($request, $order)->with('status', $result['changed']
            ? __('Disetujui. Premium aktif sampai :end (UTC).', ['end' => $result['grant']->ends_at->utc()->format('Y-m-d H:i')])
            : __('Order ini sudah disetujui sebelumnya; tidak ada perubahan.'));
    }

    public function reject(Request $request, Order $order)
    {
        $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $this->payments->reject($request->user(), $order->id, $request->input('reason'));

        return $this->afterDecision($request, $order)->with('status', __('Order ditolak.'));
    }

    private function afterDecision(Request $request, Order $order)
    {
        if ($request->input('return_to') === 'queue') {
            return redirect()->route('admin.payments.index', $request->only(['q', 'status']));
        }

        return redirect()->route('admin.payments.show', $order);
    }

    public function clarify(Request $request, Order $order)
    {
        $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $this->payments->clarify($request->user(), $order->id, $request->input('reason'));

        return $this->afterDecision($request, $order)->with('status', __('Permintaan klarifikasi dicatat.'));
    }
}
