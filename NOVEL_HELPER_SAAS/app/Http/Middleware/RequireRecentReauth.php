<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Sensitive staff actions need password + TOTP confirmed within the last N minutes. */
class RequireRecentReauth
{
    public function handle(Request $request, Closure $next): Response
    {
        $at = (int) $request->session()->get('reauth_at', 0);
        if (time() - $at > 60 * (int) config('novel_helper.security.reauth_minutes', 10)) {
            $back = $request->isMethod('GET') ? $request->fullUrl() : url()->previous();
            $request->session()->put('reauth.intended', $back);

            return redirect()->route('admin.reauth')->with('status', __('Konfirmasi kata sandi dan kode MFA untuk melanjutkan tindakan sensitif. Tindakan belum dijalankan.'));
        }

        return $next($request);
    }
}
