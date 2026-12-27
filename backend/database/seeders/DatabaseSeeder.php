<?php

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $adminEmail = config('services.nova_admin.email');
        $adminPassword = config('services.nova_admin.password');
        if ($adminEmail || $adminPassword) {
            if (! $adminEmail || ! $adminPassword || \strlen($adminPassword) < 16) {
                throw new \InvalidArgumentException('Set NOVA_ADMIN_EMAIL and a NOVA_ADMIN_PASSWORD of at least 16 characters.');
            }

            User::updateOrCreate(
                ['email' => $adminEmail],
                [
                    'name' => 'Nova Admin',
                    'password' => Hash::make($adminPassword),
                    'email_verified_at' => now(),
                    'is_admin' => true,
                ],
            );
        }

        $catalog = [
            'Điện tử' => [
                ['name' => 'Tai nghe Nova Pro', 'price' => 1290000, 'stock' => 25, 'description' => 'Tai nghe chống ồn, pin 32 giờ và kết nối Bluetooth 5.3.', 'image_url' => 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Đồng hồ Nova Watch', 'price' => 2490000, 'stock' => 18, 'description' => 'Theo dõi sức khỏe, thông báo thông minh và chống nước.', 'image_url' => 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Loa không dây Mini', 'price' => 890000, 'stock' => 32, 'description' => 'Âm thanh sống động, loa nhỏ gọn và pin 12 giờ.', 'image_url' => 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Bàn phím cơ Nova Keys', 'price' => 1590000, 'stock' => 15, 'description' => 'Switch tactile, đèn RGB và layout tối ưu cho làm việc.', 'image_url' => 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=900&q=80'],
            ],
            'Thời trang' => [
                ['name' => 'Áo khoác Everyday', 'price' => 790000, 'stock' => 40, 'description' => 'Form thoải mái, chất liệu nhẹ và dễ phối đồ.', 'image_url' => 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Sneaker Nova One', 'price' => 1890000, 'stock' => 22, 'description' => 'Thiết kế tối giản, đế êm và phù hợp đi hàng ngày.', 'image_url' => 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Balo Urban', 'price' => 650000, 'stock' => 35, 'description' => 'Ngăn chống sốc laptop 15 inch và chất liệu chống nước.', 'image_url' => 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=80'],
            ],
            'Gia dụng' => [
                ['name' => 'Máy pha cà phê', 'price' => 2190000, 'stock' => 12, 'description' => 'Pha espresso nhanh, dễ vệ sinh và tiết kiệm điện.', 'image_url' => 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Đèn bàn Studio', 'price' => 590000, 'stock' => 28, 'description' => 'Ánh sáng 3 chế độ, cổng sạc USB và thiết kế tinh tế.', 'image_url' => 'https://images.unsplash.com/photo-1534073828943-f801091bb18c?auto=format&fit=crop&w=900&q=80'],
                ['name' => 'Bình giữ nhiệt 750ml', 'price' => 320000, 'stock' => 50, 'description' => 'Giữ nhiệt lạnh/hot lâu, inox 304 và nắp chống tràn.', 'image_url' => 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=900&q=80'],
            ],
        ];

        foreach ($catalog as $categoryName => $products) {
            $category = Category::updateOrCreate(
                ['slug' => Str::slug($categoryName)],
                ['name' => $categoryName],
            );

            foreach ($products as $product) {
                DB::transaction(function () use ($category, $product) {
                    $createdProduct = Product::firstOrCreate(
                        ['slug' => Str::slug($product['name'])],
                        [
                            'category_id' => $category->id,
                            'name' => $product['name'],
                            'description' => $product['description'],
                            'price' => $product['price'],
                            'stock' => 0,
                            'image_url' => $product['image_url'],
                            'is_active' => true,
                        ],
                    );

                    if ($createdProduct->wasRecentlyCreated) {
                        $createdProduct->setInventory($product['stock'], 'opening', null);
                    }
                });
            }
        }

        User::updateOrCreate(
            ['email' => 'test@example.com'],
            [
                'name' => 'Test User',
                'password' => Hash::make('password123'),
                'email_verified_at' => now(),
                'is_admin' => false,
            ],
        );
    }
}
