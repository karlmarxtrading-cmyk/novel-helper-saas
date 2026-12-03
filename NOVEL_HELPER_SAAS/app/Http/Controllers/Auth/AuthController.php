<?php

namespace App\Http\Controllers\Auth;

use App\Accounts\AuditLogger;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Email;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

/** Email + password only. No passkey, magic link, social login or SSO (contract §2). */
class AuthController extends Controller
{
    public function showRegister()
    {
        return view('auth.register');
    }

    public function register(Request $request, AuditLogger $audit)
    {
        $request->merge(['email' => Email::normalize($request->input('email'))]);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'email' => ['required', 'string', 'email:rfc', 'max:190', 'unique:users,email'],
            'password' => ['required', 'confirmed', Password::min(10)],
        ]);
        // Only name/email/password are read: a posted role/status is ignored (always role=user).
        $user = new User(['name' => $data['name'], 'email' => $data['email'], 'password' => $data['password']]);
        $user->role = User::ROLE_USER;
        $user->status = User::STATUS_ACTIVE;
        $user->save();
        $audit->record($user, 'user.register', $user);

        Auth::login($user);
        $this->startSession($request, $user);

        $mailOk = config('mail.default') !== 'log' || \App\Billing\StagingTrial::mailSandbox($user);
        try {
            $user->sendEmailVerificationNotification();
        } catch (\Throwable $e) {
            $mailOk = false;
            Log::warning('verification mail failed', ['user_id' => $user->id, 'error' => class_basename($e)]);
        }

        return redirect()->route('account')->with('status', $mailOk
            ? __('Akun dibuat. Kami mengirim tautan verifikasi email; dashboard dapat dipakai sekarang.')
            : __('Akun dibuat, tetapi email verifikasi belum terkirim karena layanan email bermasalah. Anda dapat mengirim ulang dari dashboard.'));
    }

    public function showLogin()
    {
        return view('auth.login');
    }

    public function login(Request $request, AuditLogger $audit)
    {
        $request->validate(['email' => ['required', 'string'], 'password' => ['required', 'string']]);
        $email = Email::normalize($request->input('email'));
        $key = 'login:'.sha1($email).'|'.$request->ip();
        if (RateLimiter::tooManyAttempts($key, 5)) {
            throw ValidationException::withMessages(['email' => __('Terlalu banyak percobaan. Coba lagi dalam :s detik.', ['s' => RateLimiter::availableIn($key)])]);
        }
        if (! Auth::attempt(['email' => $email, 'password' => $request->input('password')])) {
            RateLimiter::hit($key, 60);
            throw ValidationException::withMessages(['email' => __('Email atau kata sandi salah.')]);
        }
        $user = Auth::user();
        if (! $user->isActive()) {
            Auth::logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
            RateLimiter::hit($key, 60);
            throw ValidationException::withMessages(['email' => __('Akun ini tidak dapat masuk saat ini. Hubungi bantuan dengan menyebut email akun.')]);
        }
        RateLimiter::clear($key);
        $this->startSession($request, $user);
        $user->forceFill(['last_login_at' => now()])->save();
        $audit->record($user, 'auth.login', $user);

        if ($user->must_change_password) {
            return redirect()->route('password.change');
        }
        if ($user->isStaff()) {
            return redirect()->route($user->hasMfa() ? 'mfa.challenge' : 'mfa.setup');
        }

        return redirect()->intended(route('account'));
    }

    public function logout(Request $request)
    {
        // Ends the server session only. Local manuscripts (IndexedDB) are NOT touched.
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login')->with('status', __('Anda telah keluar. Naskah lokal di perangkat ini tidak dihapus.'));
    }

    public static function startSessionFor(Request $request, User $user): void
    {
        $request->session()->regenerate();
        $request->session()->put('security_stamp', $user->security_stamp);
        $request->session()->forget(['mfa_passed_at', 'reauth_at']);
    }

    private function startSession(Request $request, User $user): void
    {
        self::startSessionFor($request, $user);
    }
}
