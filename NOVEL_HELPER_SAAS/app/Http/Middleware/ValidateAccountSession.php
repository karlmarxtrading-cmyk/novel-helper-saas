<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Ends any session whose account was suspended/deleted or whose security stamp
 * was rotated (suspend, role change, staff password reset). Runs on every web request.
 */
class ValidateAccountSession
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = Auth::user();
        if ($user && (! $user->isActive() || ! hash_equals((string) $user->security_stamp, (string) $request->session()->get('security_stamp')))) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
            if (! $request->is('studio', 'studio/*')) {
                return redirect()->route('login')->with('status', __('Sesi Anda telah berakhir. Silakan masuk kembali.'));
            }
        }

        return $next($request);
    }
}
