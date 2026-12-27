<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ProductController extends Controller
{
    public function categories(): JsonResponse
    {
        return response()->json([
            'data' => Category::withCount([
                'products' => fn ($query) => $query->where('is_active', true),
            ])->orderBy('name')->get(),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'category' => ['sometimes', 'string', 'max:100'],
            'search' => ['sometimes', 'string', 'max:100'],
            'sort' => ['sometimes', 'in:featured,price_asc,price_desc,name_asc'],
            'min_price' => ['sometimes', 'numeric', 'min:0', 'max:9999999999.99'],
            'max_price' => ['sometimes', 'numeric', 'min:0', 'max:9999999999.99'],
            'in_stock' => ['sometimes', 'boolean'],
            'favorite_ids' => ['sometimes', 'array', 'max:100'],
            'favorite_ids.*' => ['integer', 'min:1'],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:48'],
        ]);

        $products = Product::with('category')
            ->where('is_active', true)
            ->when(isset($filters['favorite_ids']), function ($query) use ($filters) {
                $query->whereIn('id', $filters['favorite_ids']);
            })
            ->when(isset($filters['category']), function ($query) use ($filters) {
                $query->whereHas('category', fn ($category) => $category->where('slug', $filters['category']));
            })
            ->when(isset($filters['search']), function ($query) use ($filters) {
                $search = $filters['search'];
                $query->where(function ($q) use ($search) {
                    $q->where('name', 'like', "%{$search}%")
                        ->orWhere('description', 'like', "%{$search}%");
                });
            })
            ->when(isset($filters['min_price']), fn ($query) => $query->where('price', '>=', $filters['min_price']))
            ->when(isset($filters['max_price']), fn ($query) => $query->where('price', '<=', $filters['max_price']))
            ->when($request->boolean('in_stock'), fn ($query) => $query->where('stock', '>', 0))
            ->when(($filters['sort'] ?? 'featured') === 'price_asc', fn ($query) => $query->orderBy('price'))
            ->when(($filters['sort'] ?? 'featured') === 'price_desc', fn ($query) => $query->orderByDesc('price'))
            ->when(($filters['sort'] ?? 'featured') === 'name_asc', fn ($query) => $query->orderBy('name'))
            ->when(($filters['sort'] ?? 'featured') === 'featured', fn ($query) => $query->orderByDesc('created_at'))
            ->orderBy('id')
            ->paginate($filters['per_page'] ?? 12);

        return response()->json($products);
    }

    public function show(string $slug): JsonResponse
    {
        $product = Product::with('category')->where('slug', $slug)->where('is_active', true)->firstOrFail();

        return response()->json(['data' => $product]);
    }

    public function adminIndex(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);
        $filters = $request->validate([
            'search' => ['sometimes', 'string', 'max:100'],
        ]);

        $products = Product::with('category')
            ->when(isset($filters['search']), function ($query) use ($filters) {
                $search = $filters['search'];
                $query->where(function ($productQuery) use ($search) {
                    $productQuery->where('name', 'like', "%{$search}%")
                        ->orWhere('slug', 'like', "%{$search}%");
                });
            })
            ->orderByDesc('updated_at')
            ->paginate(12);

        return response()->json([
            'data' => $products,
            'summary' => [
                'total_products' => Product::count(),
                'active_products' => Product::where('is_active', true)->count(),
                'low_stock_products' => Product::where('is_active', true)->where('stock', '<=', 5)->count(),
                'stock_units' => Product::sum('stock'),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);
        $data = $this->validatedProductData($request);
        $data['slug'] = $this->productSlug($data['name']);

        $product = DB::transaction(function () use ($data, $request) {
            $stock = (int) $data['stock'];
            $product = Product::create(array_replace($data, ['stock' => 0]));
            $product->setInventory($stock, 'opening', $request->user()->id);

            return $product;
        });

        return response()->json(['data' => $product->load('category')], 201);
    }

    public function update(Request $request, Product $product): JsonResponse
    {
        $this->authorizeAdmin($request);
        $data = $this->validatedProductData($request, updating: true);
        $product = DB::transaction(function () use ($data, $product, $request) {
            $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
            $stock = $data['stock'] ?? null;
            unset($data['stock']);
            $locked->update($data);

            if ($stock !== null) {
                $locked->setInventory((int) $stock, 'adjustment', $request->user()->id);
            }

            return $locked;
        });

        return response()->json(['data' => $product->load('category')]);
    }

    public function inventory(Request $request, Product $product): JsonResponse
    {
        $this->authorizeAdmin($request);

        return response()->json([
            'product' => $product->only(['id', 'name', 'stock']),
            'data' => $product->inventoryMovements()->with('actor:id,name')->latest('id')->paginate(20),
        ]);
    }

    public function adjustInventory(Request $request, Product $product): JsonResponse
    {
        $this->authorizeAdmin($request);
        $data = $request->validate([
            'delta' => ['required', 'integer', 'between:-4294967295,4294967295', 'not_in:0'],
            'note' => ['required', 'string', 'max:255'],
        ]);
        $updated = DB::transaction(function () use ($product, $request, $data) {
            $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
            $stock = $locked->stock + (int) $data['delta'];
            $locked->setInventory($stock, 'adjustment', $request->user()->id, note: $data['note']);

            return $locked;
        });

        return response()->json(['data' => $updated->only(['id', 'name', 'stock'])]);
    }

    public function destroy(Request $request, Product $product): JsonResponse
    {
        $this->authorizeAdmin($request);
        DB::transaction(function () use ($product) {
            $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
            $hasCancellableOrders = DB::table('order_items')
                ->join('orders', 'orders.id', '=', 'order_items.order_id')
                ->where('order_items.product_id', $locked->id)
                ->whereIn('orders.status', ['pending', 'confirmed'])
                ->exists();
            abort_if($hasCancellableOrders, 409, 'Sản phẩm có đơn hàng đang chờ xử lý. Hãy ẩn sản phẩm nếu cần.');
            $locked->delete();
        });

        return response()->json(['message' => 'Đã xóa sản phẩm.']);
    }

    private function validatedProductData(Request $request, bool $updating = false): array
    {
        return $request->validate([
            'category_id' => ['nullable', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:5000'],
            'price' => ['required', 'numeric', 'min:0', 'max:9999999999.99'],
            'stock' => [$updating ? 'sometimes' : 'required', 'integer', 'min:0', 'max:4294967295'],
            'image_url' => ['nullable', 'url', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
        ]);
    }

    private function productSlug(string $name): string
    {
        return (Str::slug($name) ?: 'product').'-'.Str::lower(Str::random(5));
    }

    private function authorizeAdmin(Request $request): void
    {
        abort_unless($request->user()?->is_admin, 403, 'Chỉ quản trị viên mới được thực hiện.');
    }
}
