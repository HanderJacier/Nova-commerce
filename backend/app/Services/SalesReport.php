<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

class SalesReport
{
    public const TIME_ZONE = 'Asia/Ho_Chi_Minh';

    private const STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];

    public function daily(CarbonImmutable $from, CarbonImmutable $to): array
    {
        // Both supported databases store order timestamps in UTC.
        $localDate = DB::connection()->getDriverName() === 'sqlite'
            ? "date(orders.created_at, '+7 hours')"
            : 'DATE(DATE_ADD(orders.created_at, INTERVAL 7 HOUR))';
        $rows = $this->orders($from, $to)
            ->selectRaw("{$localDate} AS report_date, status, COUNT(*) AS orders")
            ->selectRaw('SUM(total) AS total, SUM(subtotal) AS subtotal, SUM(discount_total) AS discount_total, SUM(shipping_fee) AS shipping_fee')
            ->groupByRaw("{$localDate}, status")
            ->get();

        $emptyDay = [
            'orders' => 0,
            'delivered_orders' => 0,
            'cancelled_orders' => 0,
            'items_subtotal' => 0,
            'discounts' => 0,
            'shipping' => 0,
            'revenue' => 0,
        ];
        $days = [];
        for ($day = $from; $day <= $to; $day = $day->addDay()) {
            $days[$day->toDateString()] = $emptyDay;
        }

        $byStatus = array_fill_keys(self::STATUSES, 0);
        foreach ($rows as $row) {
            $count = (int) $row->orders;
            $byStatus[$row->status] = ($byStatus[$row->status] ?? 0) + $count;
            $day = &$days[$row->report_date];
            $day['orders'] += $count;
            if ($row->status === 'delivered') {
                $day['delivered_orders'] += $count;
                $day['items_subtotal'] += $this->minor($row->subtotal);
                $day['discounts'] += $this->minor($row->discount_total);
                $day['shipping'] += $this->minor($row->shipping_fee);
                $day['revenue'] += $this->minor($row->total);
            } elseif ($row->status === 'cancelled') {
                $day['cancelled_orders'] += $count;
            }
            unset($day);
        }

        $daily = [];
        $summary = $emptyDay;
        foreach ($days as $date => $day) {
            foreach ($day as $metric => $value) {
                $summary[$metric] += $value;
            }
            $daily[] = ['date' => $date] + $this->displayMoney($day);
        }

        return [
            'range' => ['from' => $from->toDateString(), 'to' => $to->toDateString(), 'timezone' => self::TIME_ZONE],
            'summary' => $this->displayMoney($summary) + ['by_status' => $byStatus],
            'daily' => $daily,
        ];
    }

    public function topProducts(CarbonImmutable $from, CarbonImmutable $to): array
    {
        return $this->orders($from, $to)
            ->where('orders.status', 'delivered')
            ->join('order_items', 'order_items.order_id', '=', 'orders.id')
            ->selectRaw('product_id, product_name, SUM(quantity) AS units, SUM(line_total) AS items_subtotal')
            ->groupBy('product_id', 'product_name')
            ->orderByDesc('units')
            ->orderByDesc('items_subtotal')
            ->orderBy('product_name')
            ->orderBy('product_id')
            ->limit(10)
            ->get()
            ->map(fn ($row) => [
                'product_id' => $row->product_id === null ? null : (int) $row->product_id,
                'name' => $row->product_name,
                'units' => (int) $row->units,
                'items_subtotal' => $this->minor($row->items_subtotal) / 100,
            ])
            ->all();
    }

    private function orders(CarbonImmutable $from, CarbonImmutable $to): Builder
    {
        return DB::table('orders')
            ->where('orders.created_at', '>=', $from->utc())
            ->where('orders.created_at', '<', $to->addDay()->utc());
    }

    private function minor(int|float|string $value): int
    {
        return (int) round((float) $value * 100);
    }

    private function displayMoney(array $metrics): array
    {
        foreach (['items_subtotal', 'discounts', 'shipping', 'revenue'] as $field) {
            $metrics[$field] /= 100;
        }

        return $metrics;
    }
}
