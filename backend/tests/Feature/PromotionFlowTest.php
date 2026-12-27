<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Promotion;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class PromotionFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_quote_and_checkout_share_pricing_and_only_a_successful_order_consumes_a_use(): void
    {
        Mail::fake();
        $first = User::factory()->create();
        $second = User::factory()->create();
        $product = Product::create([
            'name' => 'Desk lamp', 'slug' => 'desk-lamp', 'price' => 199999.50, 'stock' => 2, 'is_active' => true,
        ]);
        foreach ([$first, $second] as $buyer) {
            $buyer->cart()->create()->items()->create(['product_id' => $product->id, 'quantity' => 1]);
        }
        $promotion = Promotion::create([
            'code' => 'NOVA15', 'type' => 'percent', 'value' => 15, 'minimum_subtotal' => 150000, 'usage_limit' => 1,
        ]);
        $checkout = [
            'customer_name' => 'Buyer', 'phone' => '0900000000', 'shipping_address' => '123 Example Street',
            'promotion_code' => 'nova15',
        ];

        $this->actingAs($first, 'sanctum')->postJson('/api/orders/quote', ['promotion_code' => 'nova15'])
            ->assertOk()
            ->assertJsonPath('data.discount_total', 29999.93)
            ->assertJsonPath('data.total', 199999.57);
        $this->assertSame(0, $promotion->fresh()->used_count);

        $this->postJson('/api/orders', $checkout + ['expected_total' => 200000])->assertConflict();
        $this->assertDatabaseCount('orders', 0);
        $this->assertSame(0, $promotion->fresh()->used_count);
        $this->assertSame(2, $product->fresh()->stock);

        $response = $this->postJson('/api/orders', $checkout + ['expected_total' => 199999.57])
            ->assertCreated()
            ->assertJsonPath('data.promotion_code', 'NOVA15')
            ->assertJsonPath('data.discount_total', 29999.93);
        $this->actingAs($second, 'sanctum')->postJson('/api/orders', $checkout)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('promotion_code');
        $this->assertSame(1, $product->fresh()->stock);
        $this->assertDatabaseCount('orders', 1);

        $promotion->update(['value' => 25, 'is_active' => false]);
        $orderUrl = '/api/orders/'.$response->json('data.id');
        $this->actingAs($first, 'sanctum')->getJson($orderUrl)
            ->assertOk()
            ->assertJsonPath('data.promotion_code', 'NOVA15');
        $this->assertDatabaseHas('orders', ['id' => $response->json('data.id'), 'discount_total' => 29999.93]);
        $this->postJson($orderUrl.'/cancel')->assertOk();
        $this->assertSame(2, $product->fresh()->stock);
        $this->assertSame(1, $promotion->fresh()->used_count);
    }

    public function test_fixed_discount_is_capped_and_expired_or_ineligible_codes_are_rejected(): void
    {
        $buyer = User::factory()->create();
        $product = Product::create([
            'name' => 'Cable', 'slug' => 'cable', 'price' => 50000, 'stock' => 1, 'is_active' => true,
        ]);
        $buyer->cart()->create()->items()->create(['product_id' => $product->id, 'quantity' => 1]);
        Promotion::create(['code' => 'FIXED', 'type' => 'fixed', 'value' => 100000]);
        Promotion::create(['code' => 'MINIMUM', 'type' => 'fixed', 'value' => 10000, 'minimum_subtotal' => 100000]);
        Promotion::create(['code' => 'EXPIRED', 'type' => 'fixed', 'value' => 10000, 'ends_at' => now()->subMinute()]);
        Promotion::create(['code' => 'FUTURE', 'type' => 'fixed', 'value' => 10000, 'starts_at' => now()->addHour()]);
        Promotion::create(['code' => 'DISABLED', 'type' => 'fixed', 'value' => 10000, 'is_active' => false]);

        $this->actingAs($buyer, 'sanctum')->postJson('/api/orders/quote', ['promotion_code' => 'FIXED'])
            ->assertOk()
            ->assertJsonPath('data.discount_total', 50000)
            ->assertJsonPath('data.total', 30000);
        foreach (['MINIMUM', 'EXPIRED', 'FUTURE', 'DISABLED', 'UNKNOWN'] as $code) {
            $this->postJson('/api/orders/quote', ['promotion_code' => $code])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('promotion_code');
        }
        $this->assertDatabaseCount('orders', 0);
    }

    public function test_only_admin_can_manage_promotions_and_the_code_cannot_be_renamed(): void
    {
        $customer = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $payload = [
            'code' => 'launch-10', 'type' => 'fixed', 'value' => 10000, 'minimum_subtotal' => 0,
            'usage_limit' => 10, 'starts_at' => null, 'ends_at' => null, 'is_active' => true,
        ];
        $this->actingAs($customer, 'sanctum')->getJson('/api/admin/promotions')->assertForbidden();
        $this->postJson('/api/admin/promotions', $payload)->assertForbidden();

        $result = $this->actingAs($admin, 'sanctum')->postJson('/api/admin/promotions', $payload)
            ->assertCreated()
            ->assertJsonPath('data.code', 'LAUNCH-10');
        $this->postJson('/api/admin/promotions', $payload)->assertUnprocessable();
        $id = $result->json('data.id');
        $this->putJson("/api/admin/promotions/{$id}", array_replace($payload, ['is_active' => false, 'code' => 'OTHER']))
            ->assertOk()
            ->assertJsonPath('data.code', 'LAUNCH-10')
            ->assertJsonPath('data.is_active', false);
        $this->getJson('/api/admin/promotions')->assertOk()->assertJsonPath('data.data.0.code', 'LAUNCH-10');
    }
}
