<?php

namespace App\Services;

use App\Models\Promotion;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class CheckoutPricing
{
    private const MAX_MINOR = 999999999999;

    public const CODE_RULE = 'regex:/\A[A-Z0-9_-]{3,32}\z/i';

    public function promotion(?string $code, bool $lock = false): ?Promotion
    {
        if ($code === null) {
            return null;
        }

        $query = Promotion::where('code', Str::upper($code));
        $promotion = $lock ? $query->lockForUpdate()->first() : $query->first();
        if (! $promotion) {
            throw ValidationException::withMessages(['promotion_code' => 'Mã ưu đãi không tồn tại.']);
        }

        return $promotion;
    }

    public function totals(int $subtotal, ?Promotion $promotion): array
    {
        abort_if($subtotal > self::MAX_MINOR, 422, 'Giá trị đơn hàng vượt giới hạn.');
        $discount = $promotion ? $this->discount($subtotal, $promotion) : 0;
        $shipping = $subtotal >= 50000000 ? 0 : 3000000;
        $total = $subtotal - $discount + $shipping;
        abort_if($total > self::MAX_MINOR, 422, 'Giá trị đơn hàng vượt giới hạn.');

        return [
            'subtotal' => $subtotal / 100,
            'shipping_fee' => $shipping / 100,
            'discount_total' => $discount / 100,
            'total' => $total / 100,
            'promotion_code' => $promotion?->code,
        ];
    }

    public function unitMinor(string $price): int
    {
        [$whole, $fraction] = array_pad(explode('.', $price, 2), 2, '');

        return (int) $whole * 100 + (int) str_pad($fraction, 2, '0');
    }

    private function discount(int $subtotal, Promotion $promotion): int
    {
        $now = now();
        $error = match (true) {
            ! $promotion->is_active => 'Mã ưu đãi đã ngừng áp dụng.',
            $promotion->starts_at?->isAfter($now) === true => 'Mã ưu đãi chưa bắt đầu.',
            $promotion->ends_at?->lessThanOrEqualTo($now) === true => 'Mã ưu đãi đã hết hạn.',
            $promotion->usage_limit !== null && $promotion->used_count >= $promotion->usage_limit => 'Mã ưu đãi đã hết lượt sử dụng.',
            $subtotal < $promotion->minimum_subtotal * 100 => 'Giỏ hàng chưa đạt giá trị tối thiểu của mã ưu đãi.',
            default => null,
        };
        if ($error !== null) {
            throw ValidationException::withMessages(['promotion_code' => $error]);
        }

        return $promotion->type === 'percent'
            ? intdiv($subtotal * $promotion->value + 50, 100)
            : min($subtotal, $promotion->value * 100);
    }
}
