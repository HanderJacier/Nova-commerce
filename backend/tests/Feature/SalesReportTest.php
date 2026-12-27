<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SalesReportTest extends TestCase
{
    use RefreshDatabase;

    public function test_report_uses_vietnam_dates_and_counts_only_delivered_orders_as_revenue(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $buyer = User::factory()->create();
        $this->order($buyer, 'delivered', '2026-12-24 16:59:59', 999999);
        $delivered = $this->order($buyer, 'delivered', '2026-12-24 17:00:00', 250000, 30000, 50000);
        $this->order($buyer, 'pending', '2026-12-25 01:00:00', 500000);
        $this->order($buyer, 'cancelled', '2026-12-25 16:59:59', 500000);
        $shipping = $this->order($buyer, 'shipped', '2026-12-25 17:00:00', 500000);
        $this->order($buyer, 'delivered', '2026-12-27 17:00:00', 999999);
        $delivered->items()->create(['product_name' => 'Headphones', 'unit_price' => 125000, 'quantity' => 2, 'line_total' => 250000]);
        $shipping->items()->create(['product_name' => 'Excluded from sold items', 'unit_price' => 50000, 'quantity' => 10, 'line_total' => 500000]);

        $this->actingAs($admin, 'sanctum')->getJson('/api/admin/reports/sales?from=2026-12-25&to=2026-12-27')
            ->assertOk()
            ->assertJsonPath('data.range.timezone', 'Asia/Ho_Chi_Minh')
            ->assertJsonPath('data.summary.orders', 4)
            ->assertJsonPath('data.summary.delivered_orders', 1)
            ->assertJsonPath('data.summary.cancelled_orders', 1)
            ->assertJsonPath('data.summary.by_status.shipped', 1)
            ->assertJsonPath('data.summary.items_subtotal', 250000)
            ->assertJsonPath('data.summary.discounts', 50000)
            ->assertJsonPath('data.summary.shipping', 30000)
            ->assertJsonPath('data.summary.revenue', 230000)
            ->assertJsonPath('data.daily.0.date', '2026-12-25')
            ->assertJsonPath('data.daily.0.orders', 3)
            ->assertJsonPath('data.daily.1.orders', 1)
            ->assertJsonPath('data.daily.2.revenue', 0)
            ->assertJsonCount(1, 'data.top_products')
            ->assertJsonPath('data.top_products.0.name', 'Headphones')
            ->assertJsonPath('data.top_products.0.units', 2);
    }

    public function test_csv_and_api_enforce_permissions_and_range_limits(): void
    {
        $customer = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $this->order($customer, 'delivered', '2026-12-25 02:00:00', 100000, 0, 10000);
        $this->getJson('/api/admin/reports/sales')->assertUnauthorized();
        $this->actingAs($customer, 'sanctum')->getJson('/api/admin/reports/sales')->assertForbidden();
        $this->get('/api/admin/reports/sales.csv')->assertForbidden();

        $this->actingAs($admin, 'sanctum')->getJson('/api/admin/reports/sales?from=2026-01-01&to=2026-12-26')
            ->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->getJson('/api/admin/reports/sales?from=2026-12-26')
            ->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->getJson('/api/admin/reports/sales?from=2026-12-26&to=2026-12-25')
            ->assertUnprocessable()->assertJsonValidationErrors('to');

        $download = $this->get('/api/admin/reports/sales.csv?from=2026-12-25&to=2026-12-26');
        $download->assertOk()->assertDownload('nova-sales-2026-12-25-2026-12-26.csv');
        $this->assertSame(
            "date,orders,delivered_orders,cancelled_orders,items_subtotal_vnd,discounts_vnd,shipping_vnd,revenue_vnd\n"
            ."2026-12-25,1,1,0,100000,10000,0,90000\n"
            ."2026-12-26,0,0,0,0,0,0,0\n",
            $download->streamedContent(),
        );
    }

    private function order(User $user, string $status, string $createdAt, int $subtotal, int $shipping = 0, int $discount = 0): Order
    {
        $order = $user->orders()->make([
            'status' => $status,
            'subtotal' => $subtotal,
            'shipping_fee' => $shipping,
            'discount_total' => $discount,
            'total' => $subtotal + $shipping - $discount,
            'customer_name' => 'Buyer',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);
        $order->created_at = $createdAt;
        $order->save();

        return $order;
    }
}
