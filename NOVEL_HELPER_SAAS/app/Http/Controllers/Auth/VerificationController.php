<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

class VerificationController extends Controller
{
    public function notice(Request $request)
    {
        return $request->user()->hasVerifiedEmail() ? redirect()->route('account') : view('auth.verify-email');
    }

    public function verify(Request $request, string $id, string $hash)
    {
        $user = $request->user();
        if ((string) $user->getKey() !== $id || ! hash_equals(sha1($user->getEmailForVerification()), $hash)) {
            abort(403);
        }
        $changed = $user->newQuery()->whereKey($user->getKey())->whereNull('email_verified_at')
            ->update(['email_verified_at' => now()]);
        if (! $changed) {
            return response()->view('auth.verified', [], 410);
        }

        return redirect()->route('account')->with('status', __('Email terverifikasi.'));
    }

    public function send(Request $request)
    {
        if ($request->user()->hasVerifiedEmail()) {
            return redirect()->route('account');
        }
        try {
            $request->user()->sendEmailVerificationNotification();
        } catch (\Throwable $e) {
            Log::warning('verification mail failed', ['user_id' => $request->user()->id, 'error' => class_basename($e)]);

            return back()->withErrors(['email' => __('Email verifikasi gagal dikirim karena layanan email bermasalah. Coba lagi nanti atau hubungi bantuan.')]);
        }

        if (config('mail.default') === 'log' && ! \App\Billing\StagingTrial::mailSandbox($request->user())) {
            return back()->withErrors(['email' => __('Pengiriman email belum tersedia. Hubungi bantuan untuk verifikasi.')]);
        }
        return back()->with('status', __('Permintaan verifikasi telah diterima layanan email.'));
    }
}
