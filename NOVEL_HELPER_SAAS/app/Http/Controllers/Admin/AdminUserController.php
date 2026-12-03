<?php

namespace App\Http\Controllers\Admin;

use App\Accounts\AccessService;
use App\Accounts\AccountService;
use App\Accounts\ActionDenied;
use App\Accounts\Totp;
use App\Http\Controllers\Controller;
use App\Models\AccessGrant;
use App\Models\Order;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Buttons are shown according to role for clarity, but every POST is decided by
 * AccountService on locked rows. A hidden button is never the protection.
 */
class AdminUserController extends Controller
{
    public const ACTIONS = ['reset', 'suspend', 'unsuspend', 'role', 'revoke', 'grant', 'studio', 'delete'];

    public function __construct(private AccountService $accounts, private AccessService $access) {}

    public function index(Request $request)
    {
        $q = User::query()->orderBy('id');
        if ($s = trim((string) $request->query('q'))) {
            $q->where(fn ($w) => $w->where('email', 'like', '%'.$s.'%')->orWhere('name', 'like', '%'.$s.'%'));
        }
        if (in_array($request->query('role'), User::ROLES, true)) {
            $q->where('role', $request->query('role'));
        }
        if (in_array($request->query('status'), [User::STATUS_ACTIVE, User::STATUS_SUSPENDED], true)) {
            $q->where('status', $request->query('status'));
        }
        $activeGrantUsers = AccessGrant::query()->activeAt()->select('user_id');
        if ($request->query('premium') === 'premium') {
            // Effective Premium only: suspended accounts are never counted as Premium.
            $q->where('status', User::STATUS_ACTIVE)->whereIn('id', $activeGrantUsers);
        } elseif ($request->query('premium') === 'free') {
            $q->where(fn ($w) => $w->whereNotIn('id', $activeGrantUsers)->orWhere('status', User::STATUS_SUSPENDED));
        }
        $users = $q->paginate(50)->withQueryString();
        $ends = AccessGrant::query()->activeAt()->whereIn('user_id', $users->pluck('id'))->groupBy('user_id')->selectRaw('user_id, max(ends_at) as ends')->pluck('ends', 'user_id');

        return view('admin.users.index', ['users' => $users, 'ends' => $ends]);
    }

    public function create(Request $request)
    {
        return view('admin.users.create', ['roles' => $request->user()->isOwner() ? User::ROLES : [User::ROLE_USER]]);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'email' => ['required', 'email:rfc', 'max:190'],
            'name' => ['required', 'string', 'max:80'],
            'role' => ['required', Rule::in(User::ROLES)],
        ]);
        $result = $this->accounts->create($request->user(), $data['email'], $data['name'], $data['role']);

        return redirect()->route('admin.users.show', $result['user'])
            ->with('one_time_secret', $result['temporary_password'])
            ->with('status', __('Akun dibuat. Password sementara di bawah hanya ditampilkan sekali dan wajib diganti saat login pertama.'));
    }

    public function show(Request $request, User $user)
    {
        return view('admin.users.show', [
            'u' => $user,
            'tier' => $this->access->effectiveTier($user),
            'endsAt' => $this->access->premiumEndsAt($user),
            'grants' => AccessGrant::query()->where('user_id', $user->id)->latest('id')->get(),
            'orders' => Order::query()->where('user_id', $user->id)->latest('id')->get(),
            'sessions' => DB::table('sessions')->where('user_id', $user->id)->count(),
            'actor' => $request->user(),
        ]);
    }

    /** Explicit confirmation screen that states the consequences before any risky action. */
    public function confirm(Request $request, User $user, string $action)
    {
        abort_unless(in_array($action, self::ACTIONS, true), 404);

        return view('admin.users.confirm', [
            'u' => $user,
            'action' => $action,
            'actor' => $request->user(),
            'tier' => $this->access->effectiveTier($user),
            'endsAt' => $this->access->premiumEndsAt($user),
            'openGrants' => AccessGrant::query()->where('user_id', $user->id)->open()->count(),
            'orders' => Order::query()->where('user_id', $user->id)->count(),
            'sessions' => DB::table('sessions')->where('user_id', $user->id)->count(),
        ]);
    }

    public function resetPassword(Request $request, User $user)
    {
        $temp = $this->accounts->resetPassword($request->user(), $user->id);

        return redirect()->route('admin.users.show', $user)->with('one_time_secret', $temp)
            ->with('status', __('Password sementara dibuat; sesi lama akun ini diakhiri. Nilai ini hanya tampil sekali.'));
    }

    public function suspend(Request $request, User $user)
    {
        $request->validate(['reason' => ['required', 'string', 'min:5', 'max:500'], 'confirm' => ['accepted']]);
        $r = $this->accounts->suspend($request->user(), $user->id, $request->input('reason'));

        return redirect()->route('admin.users.show', $user)->with('status', $r['changed']
            ? __('Akun disuspend, :n grant Premium dicabut, akses efektif Free, sesi diakhiri.', ['n' => count($r['revoked_grants'])])
            : __('Akun sudah dalam status suspended; tidak ada perubahan.'));
    }

    public function unsuspend(Request $request, User $user)
    {
        $request->validate(['reason' => ['required', 'string', 'min:5', 'max:500'], 'confirm' => ['accepted']]);
        $r = $this->accounts->unsuspend($request->user(), $user->id, $request->input('reason'));

        return redirect()->route('admin.users.show', $user)->with('status', $r['changed']
            ? __('Akun aktif kembali. Akses tetap Free; Premium lama tidak dipulihkan otomatis.')
            : __('Akun sudah aktif; tidak ada perubahan.'));
    }

    public function changeRole(Request $request, User $user)
    {
        $request->validate(['role' => ['required', Rule::in(User::ROLES)], 'reason' => ['required', 'string', 'min:5', 'max:500']]);
        $r = $this->accounts->changeRole($request->user(), $user->id, $request->input('role'), $request->input('reason'));

        return redirect()->route('admin.users.show', $user)->with('status', $r['changed'] ? __('Role diubah; sesi akun ini diakhiri.') : __('Role tidak berubah.'));
    }

    public function revokePremium(Request $request, User $user)
    {
        $request->validate(['reason' => ['required', 'string', 'min:5', 'max:500'], 'confirm' => ['accepted']]);
        $r = $this->accounts->revokePremium($request->user(), $user->id, $request->input('reason'));

        return redirect()->route('admin.users.show', $user)->with('status', __(':n grant Premium dicabut. Riwayat pembayaran tetap utuh.', ['n' => count($r['revoked_grants'])]));
    }

    public function grantPremium(Request $request, User $user)
    {
        $request->validate(['days' => ['required', 'integer', 'min:1', 'max:3660'], 'reason' => ['required', 'string', 'min:5', 'max:500'], 'confirm' => ['accepted']]);
        $g = $this->accounts->grantPremium($request->user(), $user->id, (int) $request->input('days'), $request->input('reason'));

        return redirect()->route('admin.users.show', $user)->with('status', __('Grant Owner dicatat (tanpa order/settlement) sampai :end UTC.', ['end' => $g->ends_at->utc()->format('Y-m-d H:i')]));
    }

    public function studioAccess(Request $request, User $user)
    {
        $request->validate(['days' => ['required', 'integer', 'min:0', 'max:30'], 'reason' => ['required', 'string', 'min:5', 'max:500']]);
        $this->accounts->setStaffStudioAccess($request->user(), $user->id, (int) $request->input('days'), $request->input('reason'));

        return redirect()->route('admin.users.show', $user)->with('status', __('Izin uji studio staf diperbarui.'));
    }

    /** Typed email + reason + consequences accepted + password + TOTP in the same request. */
    public function hardDelete(Request $request, User $user, Totp $totp)
    {
        $request->validate([
            'typed_email' => ['required', 'string'],
            'reason' => ['required', 'string', 'min:5', 'max:500'],
            'understand' => ['accepted'],
            'password' => ['required', 'string'],
            'code' => ['required', 'string'],
        ]);
        $actor = $request->user();
        if (! Hash::check($request->input('password'), $actor->password) || ! $totp->verifyUser($actor, $request->input('code'))) {
            throw ValidationException::withMessages(['password' => __('Reautentikasi gagal: kata sandi atau kode MFA salah.')]);
        }
        $r = $this->accounts->hardDelete($actor, $user->id, $request->input('typed_email'), $request->input('reason'));

        return redirect()->route('admin.users.index')->with('status', __('Akun dihapus permanen. Catatan keuangan/audit dipertahankan dengan referensi :ref. Data lokal di perangkat pengguna tidak terhapus.', ['ref' => $r['ref']]));
    }
}
