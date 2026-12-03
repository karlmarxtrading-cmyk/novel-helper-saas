<?php

namespace App\Http\Controllers\Admin;

use App\Accounts\AuditLogger;
use App\Accounts\Totp;
use App\Http\Controllers\Controller;
use App\Models\AccessGrant;
use App\Models\AuditLog;
use App\Models\Order;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class AdminController extends Controller
{
    public function dashboard()
    {
        return view('admin.dashboard', [
            'active' => User::query()->where('status', User::STATUS_ACTIVE)->count(),
            'suspended' => User::query()->where('status', User::STATUS_SUSPENDED)->count(),
            'premium' => AccessGrant::query()->activeAt()->distinct('user_id')->count('user_id'),
            'pending' => Order::query()->whereIn('status', [Order::PENDING, Order::AWAITING, Order::CLARIFICATION])->count(),
            'paymentsEnabled' => (bool) config('novel_helper.payments_enabled'),
            'blockers' => app(\App\Billing\PaymentConfig::class)->checkoutBlockers(),
        ]);
    }

    public function showReauth()
    {
        return view('admin.reauth');
    }

    /** Password + fresh TOTP. Opens a short window for sensitive actions. */
    public function reauth(Request $request, Totp $totp, AuditLogger $audit)
    {
        $request->validate(['password' => ['required', 'string'], 'code' => ['required', 'string']]);
        $user = $request->user();
        if (! Hash::check($request->input('password'), $user->password) || ! $totp->verifyUser($user, $request->input('code'))) {
            $audit->record($user, 'reauth.failed', $user);
            throw ValidationException::withMessages(['password' => __('Kata sandi atau kode MFA salah.')]);
        }
        $request->session()->put('reauth_at', time());
        $audit->record($user, 'reauth.ok', $user);

        return redirect($request->session()->pull('reauth.intended', route('admin.dashboard')))
            ->with('status', __('Terkonfirmasi. Ulangi tindakan Anda; tindakan sebelumnya tidak dijalankan.'));
    }

    public function grants(Request $request)
    {
        $grants = AccessGrant::query()->with('user')->latest('id')
            ->when($request->query('status') === 'active', fn ($q) => $q->activeAt())
            ->when($request->query('status') === 'revoked', fn ($q) => $q->where('status', AccessGrant::REVOKED))
            ->paginate(50)->withQueryString();

        return view('admin.grants', ['grants' => $grants]);
    }

    public function audit(Request $request)
    {
        $logs = AuditLog::query()->latest('id')
            ->when($request->query('action'), fn ($q, $a) => $q->where('action', 'like', $a.'%'))
            ->when($request->query('target'), fn ($q, $t) => $q->where('target_id', (int) $t))
            ->paginate(50)->withQueryString();
        $ids = $logs->getCollection()->flatMap(fn ($l) => [$l->actor_id, $l->target_id])->filter()->unique();

        return view('admin.audit', ['logs' => $logs, 'emails' => User::query()->whereIn('id', $ids)->pluck('email', 'id')]);
    }
}
