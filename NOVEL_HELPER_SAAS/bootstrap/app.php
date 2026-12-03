<?php

use App\Accounts\ActionDenied;
use App\Http\Middleware\EnsureStaff;
use App\Http\Middleware\RequirePasswordChange;
use App\Http\Middleware\RequireRecentReauth;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\SetLocale;
use App\Http\Middleware\ValidateAccountSession;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [SetLocale::class, ValidateAccountSession::class, SecurityHeaders::class]);
        $middleware->alias([
            'staff' => EnsureStaff::class,
            'password.changed' => RequirePasswordChange::class,
            'reauth' => RequireRecentReauth::class,
        ]);
        // Only the configured host(s) are accepted (no alternative-host bypass, no host-header poisoning).
        $hosts = array_filter(array_map('trim', explode(',', (string) env('TRUSTED_HOSTS', ''))));
        if ($hosts) {
            $middleware->trustHosts(at: $hosts, subdomains: false);
        }
        $middleware->trustProxies(at: env('TRUSTED_PROXIES', '*') === '*' ? '*' : explode(',', (string) env('TRUSTED_PROXIES')));
        $middleware->redirectGuestsTo(fn () => route('login'));
        $middleware->redirectUsersTo(fn () => route('account'));
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontReport([ActionDenied::class]);
        $exceptions->render(function (ActionDenied $e, Request $request) {
            if ($request->expectsJson()) {
                return response()->json(['error' => $e->reason], 422);
            }

            return back()->withInput($request->except(['password', 'current_password', 'code', 'password_confirmation']))->withErrors(['action' => $e->userMessage()]);
        });
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => $request->expectsJson());
    })->create();
