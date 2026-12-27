<?php

namespace App\Http\Controllers;

use App\Services\SalesReport;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SalesReportController extends Controller
{
    public function show(Request $request, SalesReport $report): JsonResponse
    {
        [$from, $to] = $this->range($request);
        $data = DB::transaction(fn () => $report->daily($from, $to) + ['top_products' => $report->topProducts($from, $to)]);

        return response()->json(['data' => $data]);
    }

    public function export(Request $request, SalesReport $report): StreamedResponse
    {
        [$from, $to] = $this->range($request);
        $days = $report->daily($from, $to)['daily'];
        $filename = 'nova-sales-'.$from->toDateString().'-'.$to->toDateString().'.csv';

        return response()->streamDownload(function () use ($days) {
            $output = fopen('php://output', 'wb');
            fputcsv($output, ['date', 'orders', 'delivered_orders', 'cancelled_orders', 'items_subtotal_vnd', 'discounts_vnd', 'shipping_vnd', 'revenue_vnd'], escape: '');
            foreach ($days as $day) {
                fputcsv($output, array_values($day), escape: '');
            }
            fclose($output);
        }, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    private function range(Request $request): array
    {
        abort_unless($request->user()?->is_admin, 403, 'Chỉ quản trị viên mới được thực hiện.');
        $filters = $request->validate([
            'from' => ['required_with:to', 'date_format:Y-m-d', 'after_or_equal:2000-01-01'],
            'to' => ['required_with:from', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $today = CarbonImmutable::today(SalesReport::TIME_ZONE);
        $from = isset($filters['from']) ? CarbonImmutable::parse($filters['from'], SalesReport::TIME_ZONE) : $today->subDays(13);
        $to = isset($filters['to']) ? CarbonImmutable::parse($filters['to'], SalesReport::TIME_ZONE) : $today;
        if ($from->diffInDays($to) >= 90) {
            throw ValidationException::withMessages(['to' => 'Khoảng báo cáo tối đa 90 ngày.']);
        }

        return [$from, $to];
    }
}
