<?php

namespace App\Http\Controllers;

use App\Mail\OrderPlacedMail;
use App\Models\Order;
use App\Models\Product;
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

        $updatedOrder = DB::transaction(function () use ($order, $data) {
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
                $this->restoreInventory($lockedOrder);
            }

            $lockedOrder->update(['status' => $nextStatus]);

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

            $this->restoreInventory($ownedOrder);
            $ownedOrder->update(['status' => 'cancelled']);

            return $ownedOrder->load('items');
        });

        return response()->json(['data' => $cancelledOrder]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'customer_name' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:50'],
            'shipping_address' => ['required', 'string', 'max:2000'],
            'note' => ['nullable', 'string', 'max:2000'],
        ]);

        $order = DB::transaction(function () use ($request, $data) {
            $cart = $request->user()->cart()->lockForUpdate()->first();
            abort_if(! $cart, 422, 'Giỏ hàng đang trống.');

            $items = $cart->items()->orderBy('product_id')->lockForUpdate()->get();
            abort_if($items->isEmpty(), 422, 'Giỏ hàng đang trống.');

            $products = [];
            $subtotal = 0;
            foreach ($items as $item) {
                $product = Product::whereKey($item->product_id)->lockForUpdate()->first();
                abort_if(! $product || ! $product->is_active, 422, 'Sản phẩm không còn được bán.');
                abort_if($product->stock < $item->quantity, 422, "Sản phẩm {$product->name} không đủ tồn kho.");
                $products[$product->id] = $product;
                $subtotal += (float) $product->price * $item->quantity;
            }

            $shippingFee = $subtotal >= 500000 ? 0 : 30000;
            $order = Order::create([
                'user_id' => $request->user()->id,
                'status' => 'pending',
                'subtotal' => $subtotal,
                'shipping_fee' => $shippingFee,
                'total' => $subtotal + $shippingFee,
                'customer_name' => $data['customer_name'],
                'phone' => $data['phone'],
                'shipping_address' => $data['shipping_address'],
                'note' => $data['note'] ?? null,
            ]);

            foreach ($items as $item) {
                $product = $products[$item->product_id];
                $unitPrice = (float) $product->price;
                $order->items()->create([
                    'product_id' => $item->product_id,
                    'product_name' => $product->name,
                    'unit_price' => $unitPrice,
                    'quantity' => $item->quantity,
                    'line_total' => $unitPrice * $item->quantity,
                ]);
                $product->decrement('stock', $item->quantity);
            }
            $cart->items()->delete();

            return $order->load('items');
        });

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

    private function restoreInventory(Order $order): void
    {
        $items = $order->items()->orderBy('product_id')->lockForUpdate()->get();
        foreach ($items as $item) {
            if ($item->product_id === null) {
                continue;
            }

            $product = Product::whereKey($item->product_id)->lockForUpdate()->first();
            $product?->increment('stock', $item->quantity);
        }
    }

    private function authorizeAdmin(Request $request): void
    {
        abort_unless($request->user()?->is_admin, 403, 'Chỉ quản trị viên mới được thực hiện.');
    }
}
