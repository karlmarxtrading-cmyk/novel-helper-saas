<?php

namespace App\Http\Controllers\Auth;

use App\Accounts\AuditLogger;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Email;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Password;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;

class PasswordController extends Controller
{
    public function showForgot()
    {
        return view('auth.forgot-password');
    }

    /** Same answer whether or not the email exists (no account enumeration), and honest about mail trouble. */
    public function sendLink(Request $request)
    {
        $request->validate(['email' => ['required', 'email']]);
        try {
            Password::sendResetLink(['email' => Email::normalize($request->input('email'))]);
        } catch (\Throwable $e) {
            Log::warning('password reset mail failed', ['error' => class_basename($e)]);
        }

        return back()->with('status', __('Jika email tersebut terdaftar, kami mencoba mengirim tautan reset. Bila tidak ada email dalam 10 menit, layanan email mungkin terganggu: hubungi bantuan.'));
    }

    public function showReset(Request $request, string $token)
    {
        return view('auth.reset-password', ['token' => $token, 'email' => $request->query('email')]);
    }

    public function reset(Request $request, AuditLogger $audit)
    {
        $request->validate([
            'token' => ['required'],
            'email' => ['required', 'email'],
            'password' => ['required', 'confirmed', PasswordRule::min(10)],
        ]);
        $status = Password::reset(
            ['email' => Email::normalize($request->input('email'))] + $request->only('password', 'password_confirmation', 'token'),
            function (User $user, string $password) use ($audit) {
                $user->password = $password;
                $user->must_change_password = false;
                $user->rotateSecurityStamp();
                $user->save();
                DB::table('sessions')->where('user_id', $user->id)->delete();
                $audit->record($user, 'auth.password_reset', $user);
            }
        );
        if ($status !== Password::PASSWORD_RESET) {
            throw ValidationException::withMessages(['email' => __('Tautan reset tidak valid atau sudah kedaluwarsa.')]);
        }

        return redirect()->route('login')->with('status', __('Kata sandi diperbarui. Silakan masuk.'));
    }

    public function showChange(Request $request)
    {
        return view('auth.change-password', ['forced' => $request->user()->must_change_password]);
    }

    /** Own password change: other sessions end, THIS session stays valid. */
    public function change(Request $request, AuditLogger $audit)
    {
        $user = $request->user();
        $request->validate([
            'current_password' => ['required', 'current_password'],
            'password' => ['required', 'confirmed', PasswordRule::min(10), 'different:current_password'],
        ]);
        $user->password = $request->input('password');
        $user->must_change_password = false;
        $user->rotateSecurityStamp();
        $user->save();
        DB::table('sessions')->where('user_id', $user->id)->where('id', '!=', $request->session()->getId())->delete();
        $request->session()->regenerate();
        $request->session()->put('security_stamp', $user->security_stamp);
        $audit->record($user, 'auth.password_change', $user);

        if ($user->isStaff()) {
            return redirect()->route($user->hasMfa() ? ($request->session()->get('mfa_passed_at') ? 'admin.dashboard' : 'mfa.challenge') : 'mfa.setup')->with('status', __('Kata sandi diperbarui.'));
        }

        return redirect()->route('account')->with('status', __('Kata sandi diperbarui. Sesi di perangkat lain telah diakhiri.'));
    }
}
