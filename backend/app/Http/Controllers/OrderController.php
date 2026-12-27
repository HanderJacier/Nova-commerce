<?php

namespace App\Http\Controllers;

use App\Mail\OrderPlacedMail;
use App\Models\Cart;
use App\Models\Order;
use App\Models\Product;
use App\Services\CheckoutPricing;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;

class OrderController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $orders = $request->user()->orders()->with('items')->latest()->get();

        return response()->json(['data' => $orders]);
    }

    public function show(Request $request, Order $order): JsonResponse
    {
        abort_unless($order->user_id === $request->user()->id, 404);

        return response()->json(['data' => $order->load(['items', 'statusEvents'])]);
    }

    public function adminShow(Request $request, Order $order): JsonResponse
    {
        $this->authorizeAdmin($request);

        return response()->json(['data' => $order->load(['items', 'statusEvents'])]);
    }

    public function adminIndex(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);
        $statuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
        $filters = $request->validate([
            'status' => ['sometimes', 'string', 'in:'.implode(',', $statuses)],
            'search' => ['sometimes', 'string', 'max:100'],
        ]);

        $orders = Order::with(['items', 'user:id,name,email'])
            ->when(isset($filters['status']), fn ($query) => $query->where('status', $filters['status']))
            ->when(isset($filters['search']), function ($query) use ($filters) {
                $search = $filters['search'];
                $query->where(function ($orderQuery) use ($search) {
                    $orderQuery->where('customer_name', 'like', "%{$search}%")
                        ->orWhere('phone', 'like', "%{$search}%")
                        ->orWhereHas('user', function ($userQuery) use ($search) {
                            $userQuery->where('name', 'like', "%{$search}%")
                                ->orWhere('email', 'like', "%{$search}%");
                        });

                    if (ctype_digit($search)) {
                        $orderQuery->orWhere('id', (int) $search);
                    }
                });
            })
            ->latest()
            ->paginate(10);

        return response()->json([
            'data' => $orders,
            'summary' => [
                'total_orders' => Order::count(),
                'pending_orders' => Order::where('status', 'pending')->count(),
                'fulfillment_orders' => Order::whereIn('status', ['confirmed', 'processing', 'shipped'])->count(),
                'delivered_revenue' => Order::where('status', 'delivered')->sum('total'),
            ],
        ]);
    }

    public function updateStatus(Request $request, Order $order): JsonResponse
    {
        $this->authorizeAdmin($request);
        $statuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
        $data = $request->validate([
            'status' => ['required', 'string', 'in:'.implode(',', $statuses)],
        ]);

        $updatedOrder = DB::transaction(function () use ($order, $data, $request) {
            $lockedOrder = Order::whereKey($order->getKey())->lockForUpdate()->firstOrFail();
            $nextStatus = $data['status'];
            if ($nextStatus === $lockedOrder->status) {
                return $lockedOrder->load(['items', 'user:id,name,email']);
            }

            $transitions = [
                'pending' => ['confirmed', 'cancelled'],
                'confirmed' => ['processing', 'cancelled'],
                'processing' => ['shipped'],
                'shipped' => ['delivered'],
                'delivered' => [],
                'cancelled' => [],
            ];
            abort_unless(
                \in_array($nextStatus, $transitions[$lockedOrder->status] ?? [], true),
                422,
                'Không thể chuyển trạng thái đơn hàng theo yêu cầu.'
            );

            if ($nextStatus === 'cancelled') {
                $this->restoreInventory($lockedOrder, $request->user()->id);
            }

            $lockedOrder->update(['status' => $nextStatus]);
            $lockedOrder->statusEvents()->create(['status' => $nextStatus]);

            return $lockedOrder->load(['items', 'user:id,name,email']);
        });

        return response()->json(['data' => $updatedOrder]);
    }

    public function cancel(Request $request, Order $order): JsonResponse
    {
        $cancelledOrder = DB::transaction(function () use ($request, $order) {
            $ownedOrder = $request->user()
                ->orders()
                ->whereKey($order->getKey())
                ->lockForUpdate()
                ->firstOrFail();

            abort_if($ownedOrder->status !== 'pending', 422, 'Chỉ có thể hủy đơn hàng đang chờ xác nhận.');

            $this->restoreInventory($ownedOrder, $request->user()->id);
            $ownedOrder->update(['status' => 'cancelled']);
            $ownedOrder->statusEvents()->create(['status' => 'cancelled']);

            return $ownedOrder->load(['items', 'statusEvents']);
        });

        return response()->json(['data' => $cancelledOrder]);
    }

    public function quote(Request $request, CheckoutPricing $pricing): JsonResponse
    {
        $data = $request->validate(['promotion_code' => ['nullable', 'string', CheckoutPricing::CODE_RULE]]);
        $cart = $request->user()->cart;
        abort_if(! $cart, 422, 'Giỏ hàng đang trống.');
        [$subtotal] = $this->checkoutLines($cart, $pricing, lock: false);
        $promotion = $pricing->promotion($data['promotion_code'] ?? null);

        return response()->json(['data' => $pricing->totals($subtotal, $promotion)]);
    }

    public function store(Request $request, CheckoutPricing $pricing): JsonResponse
    {
        $data = $request->validate([
            'customer_name' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:50'],
            'shipping_address' => ['required', 'string', 'max:2000'],
            'note' => ['nullable', 'string', 'max:2000'],
            'promotion_code' => ['nullable', 'string', CheckoutPricing::CODE_RULE],
            'expected_total' => ['nullable', 'numeric', 'decimal:0,2', 'between:0,9999999999.99'],
        ]);

        $order = DB::transaction(function () use ($request, $data, $pricing) {
            $cart = $request->user()->cart()->lockForUpdate()->first();
            abort_if(! $cart, 422, 'Giỏ hàng đang trống.');
            [$subtotal, $lines] = $this->checkoutLines($cart, $pricing, lock: true);
            $promotion = $pricing->promotion($data['promotion_code'] ?? null, lock: true);
            $totals = $pricing->totals($subtotal, $promotion);
            if (isset($data['expected_total'])) {
                abort_unless((float) $data['expected_total'] === (float) $totals['total'], 409, 'Tổng tiền đã thay đổi. Vui lòng áp dụng lại mã ưu đãi để kiểm tra.');
            }

            $order = Order::create($totals + [
                'user_id' => $request->user()->id,
                'status' => 'pending',
                'customer_name' => $data['customer_name'],
                'phone' => $data['phone'],
                'shipping_address' => $data['shipping_address'],
                'note' => $data['note'] ?? null,
            ]);
            $order->statusEvents()->create(['status' => 'pending']);
            $promotion?->increment('used_count');

            foreach ($lines as [$product, $quantity, $unitMinor]) {
                $order->items()->create([
                    'product_id' => $product->id,
                    'product_name' => $product->name,
                    'unit_price' => $unitMinor / 100,
                    'quantity' => $quantity,
                    'line_total' => $unitMinor * $quantity / 100,
                ]);
                $product->setInventory($product->stock - $quantity, 'order_placed', $order->user_id, $order->id);
            }
            $cart->items()->delete();

            return $order->load('items');
        }, 3);

        try {
            Mail::to($request->user()->email)->send(new OrderPlacedMail($order));
        } catch (TransportExceptionInterface $exception) {
            Log::error('Order confirmation email could not be sent.', [
                'order_id' => $order->id,
                'exception' => $exception->getMessage(),
            ]);
        }

        return response()->json(['data' => $order], 201);
    }

    private function checkoutLines(Cart $cart, CheckoutPricing $pricing, bool $lock): array
    {
        $query = $cart->items()->orderBy('product_id');
        $items = $lock ? $query->lockForUpdate()->get() : $query->get();
        abort_if($items->isEmpty(), 422, 'Giỏ hàng đang trống.');
        $subtotal = 0;
        $lines = [];
        foreach ($items as $item) {
            $query = Product::whereKey($item->product_id);
            $product = $lock ? $query->lockForUpdate()->first() : $query->first();
            abort_if(! $product || ! $product->is_active, 422, 'Sản phẩm không còn được bán.');
            abort_if($product->stock < $item->quantity, 422, "Sản phẩm {$product->name} không đủ tồn kho.");
            $unitMinor = $pricing->unitMinor($product->price);
            $subtotal += $unitMinor * $item->quantity;
            $lines[] = [$product, $item->quantity, $unitMinor];
        }

        return [$subtotal, $lines];
    }

    private function restoreInventory(Order $order, int $actorId): void
    {
        $items = $order->items()->orderBy('product_id')->lockForUpdate()->get();
        foreach ($items as $item) {
            if ($item->product_id === null) {
                continue;
            }

            $product = Product::whereKey($item->product_id)->lockForUpdate()->first();
            if ($product) {
                $product->setInventory($product->stock + $item->quantity, 'order_cancelled', $actorId, $order->id);
            }
        }
    }

    private function authorizeAdmin(Request $request): void
    {
        abort_unless($request->user()?->is_admin, 403, 'Chỉ quản trị viên mới được thực hiện.');
    }
}
