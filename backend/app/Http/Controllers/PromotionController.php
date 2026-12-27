<?php

namespace App\Http\Controllers;

use App\Models\Promotion;
use App\Services\CheckoutPricing;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class PromotionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);

        return response()->json(['data' => Promotion::latest('id')->paginate(15)]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeAdmin($request);
        $input = $request->input('code');
        if (is_string($input)) {
            $request->merge(['code' => Str::upper($input)]);
        }
        $code = $request->validate(['code' => ['required', 'string', CheckoutPricing::CODE_RULE, 'unique:promotions,code']]);
        $promotion = Promotion::firstOrCreate($code, $this->validatedData($request));
        if (! $promotion->wasRecentlyCreated) {
            throw ValidationException::withMessages(['code' => 'Mã ưu đãi đã tồn tại.']);
        }

        return response()->json(['data' => $promotion->refresh()], 201);
    }

    public function update(Request $request, Promotion $promotion): JsonResponse
    {
        $this->authorizeAdmin($request);
        $data = $this->validatedData($request);
        $updated = DB::transaction(function () use ($promotion, $data) {
            $locked = Promotion::whereKey($promotion->id)->lockForUpdate()->firstOrFail();
            if ($data['usage_limit'] !== null && $data['usage_limit'] < $locked->used_count) {
                throw ValidationException::withMessages(['usage_limit' => 'Giới hạn không thể nhỏ hơn số lượt đã sử dụng.']);
            }
            $locked->update($data);

            return $locked;
        }, 3);

        return response()->json(['data' => $updated]);
    }

    private function validatedData(Request $request): array
    {
        $data = $request->validate([
            'type' => ['required', 'in:percent,fixed'],
            'value' => ['required', 'integer', 'min:1', $request->input('type') === 'percent' ? 'max:100' : 'max:9999999999'],
            'minimum_subtotal' => ['required', 'integer', 'between:0,9999999999'],
            'usage_limit' => ['present', 'nullable', 'integer', 'between:1,1000000000'],
            'starts_at' => ['present', 'nullable', 'date'],
            'ends_at' => ['present', 'nullable', 'date'],
            'is_active' => ['required', 'boolean'],
        ]);
        $startsAt = $data['starts_at'] ? Carbon::parse($data['starts_at'])->utc() : null;
        $endsAt = $data['ends_at'] ? Carbon::parse($data['ends_at'])->utc() : null;
        if ($startsAt && $endsAt && $endsAt->lessThanOrEqualTo($startsAt)) {
            throw ValidationException::withMessages(['ends_at' => 'Thời điểm kết thúc phải sau thời điểm bắt đầu.']);
        }

        return array_replace($data, ['starts_at' => $startsAt, 'ends_at' => $endsAt]);
    }

    private function authorizeAdmin(Request $request): void
    {
        abort_unless($request->user()?->is_admin, 403, 'Chỉ quản trị viên mới được thực hiện.');
    }
}
