<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Portal CSP. Unlike the editor (form-action 'none'), portal forms post to 'self'.
 * Studio responses carry their own editor CSP and are left untouched.
 */
class SecurityHeaders
{
    public const PORTAL_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $h = $response->headers;
        if (! $h->has('Content-Security-Policy')) {
            $h->set('Content-Security-Policy', self::PORTAL_CSP);
        }
        $h->set('X-Content-Type-Options', 'nosniff', false);
        if (! $h->has('X-Frame-Options')) {
            $h->set('X-Frame-Options', 'DENY');
        }
        if (! $h->has('Referrer-Policy')) {
            $h->set('Referrer-Policy', 'same-origin');
        }
        if (! $h->has('Permissions-Policy')) {
            $h->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
        }
        if ($request->isSecure()) {
            $h->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        // Authenticated portal pages must not be stored by shared caches.
        if ($request->user() && ! $request->is('studio', 'studio/*')) {
            $h->set('Cache-Control', 'no-store, private');
        }

        return $response;
    }
}
