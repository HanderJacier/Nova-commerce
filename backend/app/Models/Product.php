<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property int $id
 * @property int|null $category_id
 * @property string $name
 * @property string $price
 * @property int $stock
 * @property bool $is_active
 */
class Product extends Model
{
    use HasFactory;

    protected $fillable = [
        'category_id',
        'name',
        'slug',
        'description',
        'price',
        'stock',
        'image_url',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'price' => 'decimal:2',
            'stock' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function inventoryMovements(): HasMany
    {
        return $this->hasMany(InventoryMovement::class);
    }

    // Call within a transaction while holding the product row lock.
    public function setInventory(int $quantity, string $reason, ?int $actorId, ?int $orderId = null, ?string $note = null): void
    {
        abort_if($quantity < 0 || $quantity > 4294967295, 422, 'Số lượng sau điều chỉnh vượt giới hạn tồn kho.');
        $before = $this->stock;
        if ($before === $quantity) {
            return;
        }

        $this->update(['stock' => $quantity]);
        $this->inventoryMovements()->create([
            'stock_before' => $before,
            'stock_after' => $quantity,
            'reason' => $reason,
            'actor_id' => $actorId,
            'order_id' => $orderId,
            'note' => $note,
        ]);
    }
}
