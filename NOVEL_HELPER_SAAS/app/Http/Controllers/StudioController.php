<?php

namespace App\Http\Controllers;

use App\Accounts\AccessService;
use App\Studio\StudioDist;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Premium gate for EVERY byte of the Novel Helper studio under /studio/.
 * Order: session → status → password change → entitlement, then allowlist lookup.
 * Denied asset requests get a real 401/403 (never a 200 login page); denied
 * document navigations are redirected to login or the upgrade page.
 */
class StudioController extends Controller
{
    public function __construct(private AccessService $access, private StudioDist $dist) {}

    public function __invoke(Request $request, string $path = ''): Response
    {
        // The editor uses relative URLs (base './'); it must live under a trailing slash.
        if ($request->getPathInfo() === '/studio') {
            return redirect('/studio/', 301)->withHeaders($this->denyHeaders());
        }

        $denial = $this->access->studioDenial($request->user());
        if ($denial !== null) {
            return $this->deny($request, $denial, $path);
        }

        if (! $this->dist->installed()) {
            return response('Studio build is not installed.', 503, ['Content-Type' => 'text/plain; charset=utf-8'] + $this->denyHeaders());
        }

        // Canonical paths only: encoded or aliased spellings (%2F, //, case variants) are not served,
        // even to entitled users; the raw path must equal the allowlist key exactly.
        $entry = $request->getPathInfo() === '/studio/'.$path ? $this->dist->lookup($path) : null;
        if (! $entry) {
            return response('Not found', 404, ['Content-Type' => 'text/plain; charset=utf-8'] + $this->denyHeaders());
        }

        $etag = '"'.$entry['sha256'].'"';
        $headers = $this->studioHeaders($request) + ['ETag' => $etag];
        $inm = $request->headers->get('If-None-Match');
        if ($inm !== null && in_array($etag, array_map('trim', explode(',', $inm)), true)) {
            return response('', 304, $headers);
        }

        // Range requests are answered with the full (gated) body on purpose.
        return response($this->dist->bytes($entry['path']), 200, $headers + [
            'Content-Type' => $entry['mime'],
            'Content-Length' => (string) $entry['size'],
        ]);
    }

    private function deny(Request $request, string $reason, string $path): Response
    {
        // A navigation the studio service worker re-issues arrives as mode=same-origin but keeps
        // dest=document; it must get the same login/upgrade redirect as a direct navigation.
        $isDocument = $request->headers->get('Sec-Fetch-Mode') === 'navigate'
            || ($request->headers->get('Sec-Fetch-Dest') === 'document' && in_array($path, ['', 'index.html'], true))
            || ($request->headers->get('Sec-Fetch-Mode') === null && in_array($path, ['', 'index.html'], true) && str_contains((string) $request->headers->get('Accept'), 'text/html'));

        if ($isDocument && $request->isMethod('GET')) {
            if ($reason === 'guest' || $reason === 'suspended') {
                $request->session()->put('url.intended', url('/studio/'));

                return redirect()->guest(route('login'))->withHeaders($this->denyHeaders());
            }
            if ($reason === 'password_change_required') {
                return redirect()->route('password.change')->withHeaders($this->denyHeaders());
            }

            return redirect()->route('upgrade', ['from' => 'studio'])->withHeaders($this->denyHeaders());
        }

        $status = in_array($reason, ['guest', 'suspended'], true) ? 401 : 403;

        return response($status === 401 ? 'Authentication required' : 'Premium required', $status, [
            'Content-Type' => 'text/plain; charset=utf-8',
        ] + $this->denyHeaders());
    }

    private function denyHeaders(): array
    {
        return [
            'Cache-Control' => 'no-store, private',
            'Vary' => 'Cookie',
            'X-Content-Type-Options' => 'nosniff',
            'X-Robots-Tag' => 'noindex, nofollow',
        ];
    }

    private function studioHeaders(Request $request): array
    {
        return [
            // private: no shared/CDN cache may store premium bytes; no-cache: every reuse is re-checked
            // by this gate (304 only after the entitlement check above). The service worker accepts
            // `private` (it stores into this device's own Cache API) but still refuses `no-store`.
            // Every precached byte is verified against the build manifest, including the HTML shell.
            'Cache-Control' => $request->isMethod('HEAD') ? 'private, no-store, no-transform' : 'private, no-cache, no-transform',
            'CDN-Cache-Control' => 'no-store',
            'Vary' => 'Cookie',
            'Content-Security-Policy' => $this->dist->csp(),
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
            'Permissions-Policy' => 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
            'X-Frame-Options' => 'DENY',
            'Cross-Origin-Resource-Policy' => 'same-origin',
            'X-Robots-Tag' => 'noindex, nofollow',
        ];
    }
}
