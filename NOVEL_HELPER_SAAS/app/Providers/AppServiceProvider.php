<?php

namespace App\Providers;

use Illuminate\Pagination\Paginator;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(\App\Billing\PaymentConfig::class);
    }

    public function boot(): void
    {
        // The custom staging hostname is also used by notifications generated from the console.
        if ($this->app->environment('staging') && parse_url(config('app.url'), PHP_URL_HOST) === 'novel-helper-saas-staging-staging-fbqd6q.laravel.cloud') {
            config(['app.url' => 'https://novel.laravel.cloud']);
            URL::useOrigin(config('app.url'));
        }
        \Illuminate\Auth\Notifications\VerifyEmail::toMailUsing(fn ($user, $url) => \App\Support\AccountMail::message($user, $url, true));
        \Illuminate\Auth\Notifications\ResetPassword::toMailUsing(fn ($user, $token) => \App\Support\AccountMail::message(
            $user, route('password.reset', ['token' => $token, 'email' => $user->getEmailForPasswordReset()]), false
        ));
        Paginator::defaultView('partials.pagination');
        Paginator::defaultSimpleView('partials.pagination');
        if ($this->app->isProduction() || str_starts_with((string) config('app.url'), 'https://')) {
            URL::forceScheme('https');
        }
    }
}
