<?php

namespace Tests\Feature;

use App\Accounts\AccessService;
use App\Accounts\ActionDenied;
use App\Billing\PaymentConfig;
use App\Billing\PaymentService;
use App\Billing\StagingTrial;
use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class ManualTrialTest extends TestCase
{
    use RefreshDatabase;

    public function test_only_a_selected_buyer_and_reviewer_can_settle_a_simulated_order(): void
    {
        $this->enableCanonPaymentsForTest();
        $this->app['env'] = 'staging';
        config(['novel_helper.plan.duration_days' => 180, 'novel_helper.payments_enabled' => false]);
        $buyer = User::factory()->create(['email' => 'buyer@qa.novel-helper.invalid']);
        $reviewer = User::factory()->create(['email' => 'staff@qa.novel-helper.invalid', 'role' => 'admin']);
        $outsider = User::factory()->create();
        $cfg = app(PaymentConfig::class);
        $service = app(PaymentService::class);
        $this->assertFalse($cfg->checkoutOpen($buyer));
        foreach ([[$buyer, 'buyer'], [$reviewer, 'reviewer'], [$outsider, 'buyer']] as [$user, $purpose]) {
            Cache::put('novel-helper:manual-trial:'.$user->id, ['email'=>$user->email, 'purpose'=>$purpose, 'PAYMENTS_ENABLED'=>true], 120);
        }
        $this->assertFalse($cfg->checkoutOpen($outsider));
        $this->assertTrue($cfg->checkoutOpen($buyer));
        $this->assertFalse($cfg->checkoutOpen($reviewer));
        try {
            $service->createOrder($buyer, 'anz-malvin-gandi', str_repeat('a',32));
            $this->fail('Canonical bank method entered trial checkout');
        } catch (ActionDenied $e) {
            $this->assertSame('invalid_method', $e->reason);
        }
        $order = $service->createOrder($buyer, 'qa-anz-malvin-gandi', str_repeat('a',32));
        $this->assertSame($order->id, $service->createOrder($buyer,'qa-anz-malvin-gandi',str_repeat('a',32))->id);
        $this->assertSame(StagingTrial::PROFILE,$order->payment_profile);
        $this->assertStringStartsWith('NO-TRANSFER-', $order->account_number);
        $this->assertSame(2000,$order->amount_minor);
        $this->assertSame(180,$order->duration_days);
        $this->assertSame(Order::PENDING,$service->claim($buyer,$order)->status);
        $this->assertSame('free',app(AccessService::class)->effectiveTier($buyer));
        $data=['amount'=>'20.00','currency'=>'NZD','received_at'=>now()->toDateTimeString(),'bank_reference'=>'SIMULATION-001','account_checked'=>true];
        $this->assertTrue($service->approve($reviewer,$order->id,$data)['changed']);
        $this->assertFalse($service->approve($reviewer,$order->id,$data)['changed']);
        $this->assertDatabaseCount('settlements',1);
        $this->assertSame('premium',app(AccessService::class)->effectiveTier($buyer));
        config(['novel_helper.payments_enabled' => true]);
        $normal = $service->createOrder($outsider, 'bca-mursofi', str_repeat('n', 32));
        $this->assertSame('DYNANCA_CANON', $normal->payment_profile);
        $this->assertFalse(Order::query()->forReview($reviewer)->whereKey($normal->id)->exists());
        try {
            $service->approve($reviewer, $normal->id, $data);
            $this->fail('A trial reviewer accessed a customer request');
        } catch (ActionDenied $e) {
            $this->assertSame('not_staff', $e->reason);
        }
        $this->assertDatabaseCount('settlements', 1);
        $this->assertSame('free', app(AccessService::class)->effectiveTier($outsider));
        Cache::forget('novel-helper:manual-trial:'.$buyer->id);
        $this->assertFalse($cfg->checkoutOpen($buyer));
    }
}
