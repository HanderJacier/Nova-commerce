<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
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

        $product = Product::create($data);

        return response()->json(['data' => $product->load('category')], 201);
    }

    public function update(Request $request, Product $product): JsonResponse
    {
        $this->authorizeAdmin($request);
        $data = $this->validatedProductData($request);
        if ($product->name !== $data['name']) {
            $data['slug'] = $this->productSlug($data['name']);
        }

        $product->update($data);

        return response()->json(['data' => $product->fresh()->load('category')]);
    }

    public function destroy(Request $request, Product $product): JsonResponse
    {
        $this->authorizeAdmin($request);
        $product->delete();

        return response()->json(['message' => 'Đã xóa sản phẩm.']);
    }

    private function validatedProductData(Request $request): array
    {
        return $request->validate([
            'category_id' => ['nullable', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:5000'],
            'price' => ['required', 'numeric', 'min:0', 'max:9999999999.99'],
            'stock' => ['required', 'integer', 'min:0', 'max:4294967295'],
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
