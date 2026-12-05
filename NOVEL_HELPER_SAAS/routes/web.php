<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\Admin\AdminController;
use App\Http\Controllers\Admin\AdminPaymentController;
use App\Http\Controllers\Admin\AdminUserController;
use App\Http\Controllers\Auth\AuthController;
use App\Http\Controllers\Auth\MfaController;
use App\Http\Controllers\Auth\PasswordController;
use App\Http\Controllers\Auth\VerificationController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\PageController;
use App\Http\Controllers\StudioController;
use Illuminate\Support\Facades\Route;

// ---------------------------------------------------------------- public
Route::get('/', [PageController::class, 'home'])->name('home');
Route::get('/pricing', [PageController::class, 'pricing'])->name('pricing');
Route::get('/support', [PageController::class, 'support'])->name('support');
Route::get('/terms', [PageController::class, 'terms'])->name('terms');
Route::get('/privacy', [PageController::class, 'privacy'])->name('privacy');
Route::get('/payment-policy', [PageController::class, 'paymentPolicy'])->name('payment-policy');

// ---------------------------------------------------------------- auth: email + password only
Route::middleware('guest')->group(function () {
    Route::get('/register', [AuthController::class, 'showRegister'])->name('register');
    Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:6,1');
    Route::get('/login', [AuthController::class, 'showLogin'])->name('login');
    Route::post('/login', [AuthController::class, 'login']);
    Route::get('/forgot-password', [PasswordController::class, 'showForgot'])->name('password.request');
    Route::post('/forgot-password', [PasswordController::class, 'sendLink'])->middleware('throttle:6,1')->name('password.email');
    Route::get('/reset-password/{token}', [PasswordController::class, 'showReset'])->name('password.reset');
    Route::post('/reset-password', [PasswordController::class, 'reset'])->middleware('throttle:6,1')->name('password.update');
});

Route::middleware('auth')->group(function () {
    Route::post('/logout', [AuthController::class, 'logout'])->name('logout');
    Route::get('/account/password', [PasswordController::class, 'showChange'])->name('password.change');
    Route::put('/account/password', [PasswordController::class, 'change'])->middleware('throttle:6,1')->name('password.change.update');

    Route::middleware('password.changed')->group(function () {
        // Dashboard opens WITHOUT email verification (contract §2).
        Route::get('/account', [AccountController::class, 'show'])->name('account');
        Route::get('/account/upgrade', [AccountController::class, 'upgrade'])->name('upgrade');

        Route::get('/email/verify', [VerificationController::class, 'notice'])->name('verification.notice');
        Route::get('/email/verify/{id}/{hash}', [VerificationController::class, 'verify'])->middleware(['signed', 'throttle:6,1'])->name('verification.verify');
        Route::post('/email/verification-notification', [VerificationController::class, 'send'])->middleware('throttle:3,1')->name('verification.send');

        // Orders: verification is required only for this sensitive action.
        Route::get('/orders', [OrderController::class, 'index'])->name('orders.index');
        Route::post('/orders', [OrderController::class, 'store'])->middleware(['verified', 'throttle:10,1'])->name('orders.store');
        Route::get('/orders/{order}', [OrderController::class, 'show'])->name('orders.show');
        Route::post('/orders/{order}/claim', [OrderController::class, 'claim'])->middleware('throttle:10,1')->name('orders.claim');
        Route::post('/orders/{order}/cancel', [OrderController::class, 'cancel'])->name('orders.cancel');

        // Staff MFA (TOTP). Required before /admin.
        Route::get('/mfa/setup', [MfaController::class, 'showSetup'])->name('mfa.setup');
        Route::post('/mfa/setup', [MfaController::class, 'confirmSetup'])->middleware('throttle:6,1');
        Route::get('/mfa/challenge', [MfaController::class, 'showChallenge'])->name('mfa.challenge');
        Route::post('/mfa/challenge', [MfaController::class, 'challenge'])->middleware('throttle:6,1');
    });
});

// ---------------------------------------------------------------- one admin panel for Admin + Owner
Route::middleware(['auth', 'password.changed', 'staff'])->prefix('admin')->name('admin.')->group(function () {
    Route::get('/', [AdminController::class, 'dashboard'])->name('dashboard');
    Route::get('/reauth', [AdminController::class, 'showReauth'])->name('reauth');
    Route::post('/reauth', [AdminController::class, 'reauth'])->middleware('throttle:6,1');
    Route::get('/users', [AdminUserController::class, 'index'])->name('users.index');
    Route::get('/users/create', [AdminUserController::class, 'create'])->name('users.create');
    Route::get('/users/{user}', [AdminUserController::class, 'show'])->name('users.show');
    Route::get('/users/{user}/confirm/{action}', [AdminUserController::class, 'confirm'])->name('users.confirm');
    Route::get('/payments', [AdminPaymentController::class, 'index'])->name('payments.index');
    Route::get('/payments/{order}', [AdminPaymentController::class, 'show'])->name('payments.show');
    Route::get('/grants', [AdminController::class, 'grants'])->name('grants');
    Route::get('/audit', [AdminController::class, 'audit'])->name('audit');

    Route::post('/payments/{order}/approve', [AdminPaymentController::class, 'approve'])->middleware('throttle:30,1')->name('payments.approve');

    Route::middleware(['reauth', 'throttle:30,1'])->group(function () {
        Route::post('/users', [AdminUserController::class, 'store'])->name('users.store');
        Route::post('/users/{user}/reset-password', [AdminUserController::class, 'resetPassword'])->name('users.reset');
        Route::post('/users/{user}/suspend', [AdminUserController::class, 'suspend'])->name('users.suspend');
        Route::post('/users/{user}/unsuspend', [AdminUserController::class, 'unsuspend'])->name('users.unsuspend');
        Route::post('/users/{user}/role', [AdminUserController::class, 'changeRole'])->name('users.role');
        Route::post('/users/{user}/revoke-premium', [AdminUserController::class, 'revokePremium'])->name('users.revoke');
        Route::post('/users/{user}/grant-premium', [AdminUserController::class, 'grantPremium'])->name('users.grant');
        Route::post('/users/{user}/studio-access', [AdminUserController::class, 'studioAccess'])->name('users.studio');
        Route::post('/users/{user}/hard-delete', [AdminUserController::class, 'hardDelete'])->name('users.delete');
        Route::post('/payments/{order}/reject', [AdminPaymentController::class, 'reject'])->name('payments.reject');
        Route::post('/payments/{order}/clarify', [AdminPaymentController::class, 'clarify'])->name('payments.clarify');
    });
});

// ---------------------------------------------------------------- the Premium studio: every byte gated
Route::get('/studio/{path?}', StudioController::class)->where('path', '.*')->name('studio');
