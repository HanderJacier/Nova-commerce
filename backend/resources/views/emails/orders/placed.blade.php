<x-mail::message>
# Cảm ơn bạn đã đặt hàng

Nova Commerce đã nhận đơn hàng **#{{ $order->id }}** và sẽ sớm xác nhận với bạn.

<x-mail::table>
| Sản phẩm | Số lượng | Thành tiền |
|:---------|:--------:|-----------:|
@foreach ($order->items as $item)
| {{ $item->product_name }} | {{ $item->quantity }} | {{ number_format((float) $item->line_total, 0, ',', '.') }} ₫ |
@endforeach
</x-mail::table>

@if ($order->promotion_code)
**Ưu đãi {{ $order->promotion_code }}:** −{{ number_format((float) $order->discount_total, 2, ',', '.') }} ₫
@endif

**Tổng thanh toán:** {{ number_format((float) $order->total, 2, ',', '.') }} ₫

**Người nhận:** {{ $order->customer_name }}  
**Số điện thoại:** {{ $order->phone }}  
**Địa chỉ giao hàng:** {{ $order->shipping_address }}

Chúng tôi sẽ cập nhật trạng thái đơn hàng khi đơn được xử lý.

Trân trọng,<br>
{{ config('app.name') }}
</x-mail::message>
