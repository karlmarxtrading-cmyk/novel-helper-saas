<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** /admin is for active Admin/Owner only, and only after MFA in this session. */
class EnsureStaff
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user || ! $user->isStaff() || ! $user->isActive()) {
            abort(403);
        }
        if (! $user->hasMfa()) {
            return redirect()->route('mfa.setup');
        }
        if (! $request->session()->get('mfa_passed_at')) {
            $request->session()->put('url.intended', $request->fullUrl());

            return redirect()->route('mfa.challenge');
        }

        if (\App\Billing\StagingTrial::isolated($user)) {
            $order = $request->route('order');
            $review = \App\Billing\StagingTrial::enabled($user, 'reviewer');
            if ($review && $request->routeIs('admin.dashboard')) {
                return redirect()->route('admin.payments.index');
            }
            $allowed = $request->routeIs('admin.payments.index') || $request->is('admin/reauth') || ($request->routeIs('admin.payments.*')
                && $order instanceof \App\Models\Order && $order->payment_profile === \App\Billing\StagingTrial::PROFILE
                && \App\Billing\StagingTrial::enabled($order->user, 'buyer'));
            abort_unless($review && $allowed, 403);
        }

        return $next($request);
    }
}
