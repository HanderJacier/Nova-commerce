<?php

namespace Tests\Feature;

use App\Mail\OrderPlacedMail;
use App\Models\Cart;
use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class CommerceFlowTest extends TestCase
{
    use RefreshDatabase;

    public function test_customer_can_register_and_cannot_assign_admin_role(): void
    {
        $response = $this->postJson('/api/auth/register', [
            'name' => 'Shopper',
            'email' => 'shopper@example.com',
            'password' => 'a-strong-password',
            'is_admin' => true,
        ]);

        $response->assertCreated()
            ->assertJsonStructure(['user' => ['id', 'name', 'email'], 'token']);
        $this->assertFalse(User::where('email', 'shopper@example.com')->firstOrFail()->is_admin);
    }

    public function test_customer_can_checkout_and_inventory_is_decremented(): void
    {
        Mail::fake();
        $user = User::factory()->create();
        $product = $this->createProduct(stock: 5);
        $cart = Cart::create(['user_id' => $user->id]);
        $cart->items()->create(['product_id' => $product->id, 'quantity' => 2]);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/orders', [
                'customer_name' => 'Shopper',
                'phone' => '0900000000',
                'shipping_address' => '123 Example Street',
            ])
            ->assertCreated()
            ->assertJsonPath('data.total', 2580000);

        $this->assertDatabaseHas('products', ['id' => $product->id, 'stock' => 3]);
        $this->assertDatabaseCount('orders', 1);
        $this->assertDatabaseCount('cart_items', 0);
        $orderId = $user->orders()->firstOrFail()->id;
        $this->assertDatabaseHas('inventory_movements', [
            'product_id' => $product->id,
            'order_id' => $orderId,
            'stock_before' => 5,
            'stock_after' => 3,
            'reason' => 'order_placed',
        ]);
        $this->getJson("/api/orders/{$orderId}")
            ->assertOk()
            ->assertJsonPath('data.status_events.0.status', 'pending');
        Mail::assertSent(OrderPlacedMail::class, function (OrderPlacedMail $mail) use ($user) {
            $this->assertStringContainsString('Nova Headphones', $mail->render());

            return $mail->hasTo($user->email);
        });
    }

    public function test_checkout_rejects_insufficient_stock_without_creating_an_order(): void
    {
        $user = User::factory()->create();
        $product = $this->createProduct(stock: 1);
        $cart = Cart::create(['user_id' => $user->id]);
        $cart->items()->create(['product_id' => $product->id, 'quantity' => 2]);

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/orders', [
                'customer_name' => 'Shopper',
                'phone' => '0900000000',
                'shipping_address' => '123 Example Street',
            ])
            ->assertUnprocessable();

        $this->assertDatabaseCount('orders', 0);
        $this->assertDatabaseCount('inventory_movements', 0);
        $this->assertDatabaseCount('order_status_events', 0);
        $this->assertDatabaseHas('products', ['id' => $product->id, 'stock' => 1]);
        $this->assertDatabaseCount('cart_items', 1);
    }

    public function test_customer_can_only_view_their_own_order_history(): void
    {
        $user = User::factory()->create();
        $otherUser = User::factory()->create();
        $order = $user->orders()->create([
            'status' => 'pending',
            'subtotal' => 1290000,
            'shipping_fee' => 0,
            'total' => 1290000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);
        $order->items()->create([
            'product_name' => 'Nova Headphones',
            'unit_price' => 1290000,
            'quantity' => 1,
            'line_total' => 1290000,
        ]);
        $otherUser->orders()->create([
            'status' => 'pending',
            'subtotal' => 650000,
            'shipping_fee' => 0,
            'total' => 650000,
            'customer_name' => 'Another Shopper',
            'phone' => '0900000001',
            'shipping_address' => '456 Example Street',
        ]);

        $this->actingAs($user, 'sanctum')
            ->getJson('/api/orders')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $order->id)
            ->assertJsonPath('data.0.items.0.product_name', 'Nova Headphones');
    }

    public function test_customer_can_cancel_a_pending_order_and_restore_inventory(): void
    {
        $user = User::factory()->create();
        $product = $this->createProduct(stock: 3);
        $order = $user->orders()->create([
            'status' => 'pending',
            'subtotal' => 2580000,
            'shipping_fee' => 0,
            'total' => 2580000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);
        $order->items()->create([
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1290000,
            'quantity' => 2,
            'line_total' => 2580000,
        ]);

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/orders/{$order->id}/cancel")
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        $this->assertDatabaseHas('products', ['id' => $product->id, 'stock' => 5]);
        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'cancelled']);
        $this->assertDatabaseHas('inventory_movements', [
            'product_id' => $product->id,
            'order_id' => $order->id,
            'stock_before' => 3,
            'stock_after' => 5,
            'reason' => 'order_cancelled',
        ]);
    }

    public function test_customer_cannot_cancel_another_users_order(): void
    {
        $owner = User::factory()->create();
        $otherUser = User::factory()->create();
        $order = $owner->orders()->create([
            'status' => 'pending',
            'subtotal' => 1290000,
            'shipping_fee' => 0,
            'total' => 1290000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);

        $this->actingAs($otherUser, 'sanctum')
            ->postJson("/api/orders/{$order->id}/cancel")
            ->assertNotFound();

        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'pending']);
    }

    public function test_customer_cannot_cancel_an_order_that_is_already_processing(): void
    {
        $user = User::factory()->create();
        $order = $user->orders()->create([
            'status' => 'processing',
            'subtotal' => 1290000,
            'shipping_fee' => 0,
            'total' => 1290000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);

        $this->actingAs($user, 'sanctum')
            ->postJson("/api/orders/{$order->id}/cancel")
            ->assertUnprocessable();

        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'processing']);
    }

    public function test_non_admin_cannot_create_a_product(): void
    {
        $customer = User::factory()->create();

        $this->actingAs($customer, 'sanctum')
            ->getJson('/api/admin/products')
            ->assertForbidden();

        $this->actingAs($customer, 'sanctum')
            ->postJson('/api/admin/products', [
                'name' => 'Unauthorized product',
                'price' => 100,
                'stock' => 1,
            ])
            ->assertForbidden();

        $this->actingAs($customer, 'sanctum')
            ->postJson('/api/products', [
                'name' => 'Unauthorized product',
                'price' => 100,
                'stock' => 1,
            ])
            ->assertForbidden();

        $this->assertDatabaseCount('products', 0);
    }

    public function test_non_admin_cannot_update_or_delete_products(): void
    {
        $customer = User::factory()->create();
        $product = $this->createProduct(stock: 5);
        $payload = [
            'name' => $product->name,
            'category_id' => $product->category_id,
            'price' => $product->price,
            'stock' => 5,
            'is_active' => true,
        ];

        $this->actingAs($customer, 'sanctum')
            ->putJson("/api/admin/products/{$product->id}", $payload)
            ->assertForbidden();

        $this->actingAs($customer, 'sanctum')
            ->deleteJson("/api/admin/products/{$product->id}")
            ->assertForbidden();

        $this->assertDatabaseHas('products', ['id' => $product->id, 'stock' => 5]);
    }

    public function test_guest_cannot_access_admin_product_api(): void
    {
        $this->getJson('/api/admin/products')->assertUnauthorized();
    }

    public function test_unauthenticated_api_requests_return_401_instead_of_redirecting_to_missing_login_route(): void
    {
        $this->get('/api/cart')->assertUnauthorized();
    }

    public function test_admin_can_manage_products_and_view_inventory_summary(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $category = Category::create(['name' => 'Accessories', 'slug' => 'accessories']);

        $created = $this->actingAs($admin, 'sanctum')
            ->postJson('/api/admin/products', [
                'category_id' => $category->id,
                'name' => 'Studio Lamp',
                'description' => 'Adjustable desk light.',
                'price' => 590000,
                'stock' => 4,
                'image_url' => 'https://example.com/lamp.jpg',
                'is_active' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.name', 'Studio Lamp')
            ->assertJsonPath('data.category.name', 'Accessories');

        $productId = $created->json('data.id');

        $this->getJson('/api/admin/products?search=Studio')
            ->assertOk()
            ->assertJsonPath('summary.total_products', 1)
            ->assertJsonPath('summary.active_products', 1)
            ->assertJsonPath('summary.low_stock_products', 1)
            ->assertJsonPath('summary.stock_units', 4)
            ->assertJsonPath('data.data.0.id', $productId);

        $this->putJson("/api/admin/products/{$productId}", [
            'category_id' => $category->id,
            'name' => 'Studio Lamp Pro',
            'description' => 'Updated desk light.',
            'price' => 690000,
            'stock' => 20,
            'image_url' => null,
            'is_active' => false,
        ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Studio Lamp Pro')
            ->assertJsonPath('data.is_active', false);

        $this->deleteJson("/api/admin/products/{$productId}")
            ->assertOk()
            ->assertJsonPath('message', 'Đã xóa sản phẩm.');

        $this->assertDatabaseMissing('products', ['id' => $productId]);
    }

    public function test_admin_can_filter_orders_and_advance_them_through_fulfillment(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $customer = User::factory()->create(['name' => 'Order Customer']);
        $order = $customer->orders()->create([
            'status' => 'pending',
            'subtotal' => 1290000,
            'shipping_fee' => 0,
            'total' => 1290000,
            'customer_name' => 'Order Customer',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);
        $order->items()->create([
            'product_name' => 'Nova Headphones',
            'unit_price' => 1290000,
            'quantity' => 1,
            'line_total' => 1290000,
        ]);

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/orders?status=pending&search=Order')
            ->assertOk()
            ->assertJsonPath('summary.total_orders', 1)
            ->assertJsonPath('summary.pending_orders', 1)
            ->assertJsonPath('summary.fulfillment_orders', 0)
            ->assertJsonPath('data.data.0.user.email', $customer->email)
            ->assertJsonPath('data.data.0.items.0.product_name', 'Nova Headphones');

        foreach (['confirmed', 'processing', 'shipped', 'delivered'] as $status) {
            $this->patchJson("/api/admin/orders/{$order->id}/status", ['status' => $status])
                ->assertOk()
                ->assertJsonPath('data.status', $status);
        }

        $this->getJson("/api/admin/orders/{$order->id}")
            ->assertOk()
            ->assertJsonCount(4, 'data.status_events')
            ->assertJsonPath('data.status_events.0.status', 'confirmed')
            ->assertJsonPath('data.status_events.3.status', 'delivered');

        $this->getJson('/api/admin/orders')
            ->assertOk()
            ->assertJsonPath('summary.pending_orders', 0)
            ->assertJsonPath('summary.delivered_revenue', 1290000);
    }

    public function test_admin_cancellation_of_confirmed_order_restores_inventory_once(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $customer = User::factory()->create();
        $product = $this->createProduct(stock: 3);
        $order = $customer->orders()->create([
            'status' => 'confirmed',
            'subtotal' => 2580000,
            'shipping_fee' => 0,
            'total' => 2580000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);
        $order->items()->create([
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1290000,
            'quantity' => 2,
            'line_total' => 2580000,
        ]);

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/orders/{$order->id}/status", ['status' => 'cancelled'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        $this->patchJson("/api/admin/orders/{$order->id}/status", ['status' => 'cancelled'])
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        $this->assertDatabaseHas('products', ['id' => $product->id, 'stock' => 5]);
        $this->assertDatabaseCount('inventory_movements', 1);
        $this->assertDatabaseCount('order_status_events', 1);
    }

    public function test_customer_cannot_manage_admin_order_workflow(): void
    {
        $customer = User::factory()->create();
        $order = $customer->orders()->create([
            'status' => 'pending',
            'subtotal' => 1290000,
            'shipping_fee' => 0,
            'total' => 1290000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);

        $this->actingAs($customer, 'sanctum')
            ->getJson('/api/admin/orders')
            ->assertForbidden();

        $this->patchJson("/api/admin/orders/{$order->id}/status", ['status' => 'confirmed'])
            ->assertForbidden();

        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'pending']);
    }

    public function test_admin_cannot_skip_order_fulfillment_states(): void
    {
        $admin = User::factory()->create(['is_admin' => true]);
        $customer = User::factory()->create();
        $order = $customer->orders()->create([
            'status' => 'pending',
            'subtotal' => 1290000,
            'shipping_fee' => 0,
            'total' => 1290000,
            'customer_name' => 'Shopper',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/orders/{$order->id}/status", ['status' => 'shipped'])
            ->assertUnprocessable();

        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'pending']);
    }

    public function test_default_seeder_does_not_create_a_known_admin_account(): void
    {
        config([
            'services.nova_admin.email' => null,
            'services.nova_admin.password' => null,
        ]);

        $this->seed(DatabaseSeeder::class);

        $this->assertDatabaseMissing('users', ['email' => 'admin@nova-commerce.local']);
    }

    public function test_product_search_rejects_non_string_filters(): void
    {
        $this->getJson('/api/products?search[]=invalid')
            ->assertUnprocessable();
    }

    public function test_inventory_adjustment_is_admin_only_and_records_the_stock_change(): void
    {
        $customer = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $product = $this->createProduct(stock: 2);
        $endpoint = "/api/admin/products/{$product->id}/inventory";

        $this->actingAs($customer, 'sanctum')->getJson($endpoint)->assertForbidden();
        $this->postJson($endpoint, ['delta' => 5, 'note' => 'Incoming stock'])->assertForbidden();

        $this->actingAs($admin, 'sanctum')->postJson($endpoint, ['delta' => 5, 'note' => 'Incoming stock'])
            ->assertOk()
            ->assertJsonPath('data.stock', 7);
        $this->postJson($endpoint, ['delta' => -8, 'note' => 'Invalid correction'])->assertUnprocessable();
        $this->postJson($endpoint, ['delta' => 0, 'note' => 'No change'])->assertUnprocessable();

        $this->getJson($endpoint)->assertOk()
            ->assertJsonPath('product.stock', 7)
            ->assertJsonPath('data.data.0.stock_before', 2)
            ->assertJsonPath('data.data.0.stock_after', 7)
            ->assertJsonPath('data.data.0.note', 'Incoming stock')
            ->assertJsonPath('data.data.0.actor.name', $admin->name);
        $this->assertDatabaseCount('inventory_movements', 1);
    }

    public function test_order_details_are_only_visible_to_the_owner_or_an_admin(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $admin = User::factory()->create(['is_admin' => true]);
        $order = $owner->orders()->create([
            'status' => 'pending',
            'subtotal' => 100,
            'total' => 100,
            'customer_name' => 'Owner',
            'phone' => '0900000000',
            'shipping_address' => '123 Example Street',
        ]);

        $this->actingAs($other, 'sanctum')->getJson("/api/orders/{$order->id}")->assertNotFound();
        $this->getJson("/api/admin/orders/{$order->id}")->assertForbidden();
        $this->actingAs($owner, 'sanctum')->getJson("/api/orders/{$order->id}")->assertOk();
        $this->actingAs($admin, 'sanctum')->getJson("/api/admin/orders/{$order->id}")->assertOk();
    }

    public function test_storefront_catalog_filters_and_sorts_before_paginating(): void
    {
        $category = Category::create([
            'name' => 'Electronics',
            'slug' => 'electronics',
        ]);

        for ($index = 1; $index <= 13; $index++) {
            Product::create([
                'category_id' => $category->id,
                'name' => sprintf('Product %02d', $index),
                'slug' => sprintf('product-%02d', $index),
                'price' => $index * 100000,
                'stock' => $index === 13 ? 0 : 5,
                'is_active' => true,
            ]);
        }

        $this->getJson('/api/products?category=electronics&min_price=200000&max_price=1200000&in_stock=1&sort=price_asc&per_page=5&page=2')
            ->assertOk()
            ->assertJsonPath('current_page', 2)
            ->assertJsonPath('last_page', 3)
            ->assertJsonPath('total', 11)
            ->assertJsonPath('data.0.name', 'Product 07');

        $this->getJson('/api/products?favorite_ids[]=3&favorite_ids[]=13&in_stock=1')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.name', 'Product 03');
    }

    private function createProduct(int $stock): Product
    {
        $category = Category::create([
            'name' => 'Electronics',
            'slug' => 'electronics',
        ]);

        return Product::create([
            'category_id' => $category->id,
            'name' => 'Nova Headphones',
            'slug' => 'nova-headphones',
            'price' => 1290000,
            'stock' => $stock,
            'is_active' => true,
        ]);
    }
}
