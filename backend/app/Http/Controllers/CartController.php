<?php

namespace App\Http\Controllers;

use App\Models\Cart;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CartController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $cart = $this->cartFor($request);

        return response()->json(['data' => $this->cartData($cart)]);
    }

    public function add(Request $request): JsonResponse
    {
        $data = $request->validate([
            'product_id' => ['required', 'exists:products,id'],
            'quantity' => ['sometimes', 'integer', 'min:1', 'max:99'],
            'price' => ['sometimes', 'integer', 'number', 'min:0'],
        ]);
        $quantity = $data['quantity'] ?? 1;
        $product = Product::where('id', $data['product_id'])->where('is_active', true)->firstOrFail();

        abort_if($product->stock < $quantity, 422, 'Số lượng vượt quá tồn kho.');

        $cart = $this->cartFor($request);
        $item = $cart->items()->firstOrNew(['product_id' => $product->id]);
        $newQuantity = (int) ($item->quantity ?? 0) + $quantity;
        abort_if($product->stock < $newQuantity, 422, 'Số lượng vượt quá tồn kho.');
        $item->quantity = $newQuantity;
        $item->save();

        return response()->json(['data' => $this->cartData($cart->fresh())]);
    }

    public function update(Request $request, int $itemId): JsonResponse
    {
        $data = $request->validate(['quantity' => ['required', 'integer', 'min:1', 'max:99']]);
        $cart = $this->cartFor($request);
        $item = $cart->items()->with('product')->findOrFail($itemId);
        abort_if($item->product->stock < $data['quantity'], 422, 'Số lượng vượt quá tồn kho.');
        $item->update(['quantity' => $data['quantity']]);

        return response()->json(['data' => $this->cartData($cart->fresh())]);
    }

    public function remove(Request $request, int $itemId): JsonResponse
    {
        $cart = $this->cartFor($request);
        $cart->items()->whereKey($itemId)->delete();

        return response()->json(['data' => $this->cartData($cart->fresh())]);
    }

    private function cartFor(Request $request): Cart
    {
        return Cart::firstOrCreate(['user_id' => $request->user()->id]);
    }

    private function cartData(Cart $cart): array
    {
        $items = $cart->items()->with('product.category')->get();
        $subtotal = $items->sum(fn ($item) => (float) $item->product->price * $item->quantity);

        return [
            'items' => $items,
            'subtotal' => round($subtotal, 2),
            'count' => $items->sum('quantity'),
        ];
    }
}
