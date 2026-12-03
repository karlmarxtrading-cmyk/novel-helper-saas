<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Manual bank transfer billing. No payment gateway, no auto-debit.
 * user_id columns are nullable WITHOUT cascading FKs on purpose: a hard delete
 * pseudonymises financial history instead of destroying it (contract §3.4).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders', function (Blueprint $table) {
            $table->id();
            $table->string('public_id', 26)->unique();                 // ULID shown to customer / support
            $table->unsignedBigInteger('user_id')->nullable()->index();
            $table->string('customer_ref', 64)->nullable();            // pseudonym after hard delete
            $table->string('idempotency_key', 64);
            $table->string('status', 24)->index();                     // awaiting_transfer|pending_verification|clarification|approved|rejected|cancelled
            // Frozen snapshot of what the customer was asked to pay (never recomputed).
            $table->string('plan_code', 64);
            $table->string('plan_name', 120);
            $table->string('plan_version', 64);
            $table->unsignedInteger('duration_days');
            $table->string('payment_profile', 64);
            $table->string('method_code', 64);
            $table->string('bank_name', 120);
            $table->string('account_number', 64);                     // string: keeps leading zeros and dashes
            $table->string('recipient_name', 120);
            $table->unsignedBigInteger('amount_minor');                // integer in minor units
            $table->char('currency', 3);
            $table->unsignedTinyInteger('currency_scale');
            $table->string('policy_version', 64);
            $table->json('snapshot');
            $table->timestamp('claimed_at')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->unsignedBigInteger('decided_by')->nullable();
            $table->text('decision_note')->nullable();
            $table->timestamps();
            $table->unique(['user_id', 'idempotency_key']);
        });

        Schema::create('settlements', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('order_id')->unique();          // one settlement per order
            $table->string('account_number', 64);
            $table->string('bank_reference', 128);                     // transaction id from the bank statement
            $table->unsignedBigInteger('amount_minor');
            $table->char('currency', 3);
            $table->timestamp('received_at');
            $table->unsignedBigInteger('verified_by')->nullable();
            $table->string('verified_by_ref', 64)->nullable();
            $table->text('note')->nullable();
            $table->timestamps();
            // One bank transfer can never pay two orders.
            $table->unique(['account_number', 'bank_reference']);
            $table->foreign('order_id')->references('id')->on('orders')->restrictOnDelete();
        });

        Schema::create('access_grants', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('user_id')->nullable()->index();
            $table->string('subject_ref', 64)->nullable();
            $table->string('source', 24);                              // order | owner_grant
            $table->unsignedBigInteger('order_id')->nullable()->unique(); // one grant per order (idempotent approval)
            $table->timestamp('starts_at');
            $table->timestamp('ends_at');
            $table->string('status', 16)->default('granted');          // granted | revoked
            $table->unsignedBigInteger('granted_by')->nullable();
            $table->text('grant_reason')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->unsignedBigInteger('revoked_by')->nullable();
            $table->text('revoke_reason')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'status', 'ends_at']);
            $table->foreign('order_id')->references('id')->on('orders')->restrictOnDelete();
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('actor_id')->nullable()->index();
            $table->string('actor_ref', 64)->nullable();
            $table->string('action', 64)->index();
            $table->unsignedBigInteger('target_id')->nullable()->index();
            $table->string('target_ref', 64)->nullable();
            $table->text('reason')->nullable();
            $table->json('meta')->nullable();                          // never passwords, tokens or manuscript content
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('created_at')->useCurrent()->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('access_grants');
        Schema::dropIfExists('settlements');
        Schema::dropIfExists('orders');
    }
};
