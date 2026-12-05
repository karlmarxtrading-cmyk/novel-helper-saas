<?php

namespace Tests\Unit;

use App\Models\Order;
use Tests\TestCase;

class OrderEligibilityTest extends TestCase
{
    public function test_only_claimed_pending_or_clarification_orders_offer_manual_approval(): void
    {
        foreach ([...Order::OPEN, Order::APPROVED, Order::CANCELLED, Order::REJECTED] as $state) {
            foreach ([null, now()] as $claim) {
                $order = new Order(['status' => $state, 'claimed_at' => $claim]);
                $expected = $claim !== null && in_array($state, [Order::PENDING, Order::CLARIFICATION], true);
                $this->assertSame($expected, $order->canApproveManually(), $state);
            }
        }
    }
}
