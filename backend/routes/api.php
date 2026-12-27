<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\CartController;
use App\Http\Controllers\OrderController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\PromotionController;
use App\Http\Controllers\SalesReportController;

Route::post('/auth/register', [AuthController::class, 'register'])->middleware('throttle:5,1');
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:5,1');

Route::get('/categories', [ProductController::class, 'categories']);
Route::get('/products', [ProductController::class, 'index']);
Route::get('/products/{slug}', [ProductController::class, 'show']);

Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);

    Route::get('/cart', [CartController::class, 'show']);
    Route::post('/cart/items', [CartController::class, 'add']);
    Route::patch('/cart/items/{itemId}', [CartController::class, 'update']);
    Route::delete('/cart/items/{itemId}', [CartController::class, 'remove']);

    Route::get('/orders', [OrderController::class, 'index']);
    Route::post('/orders', [OrderController::class, 'store']);
    Route::post('/orders/quote', [OrderController::class, 'quote'])->middleware('throttle:30,1');
    Route::get('/orders/{order}', [OrderController::class, 'show'])->whereNumber('order');
    Route::post('/orders/{order}/cancel', [OrderController::class, 'cancel']);
    Route::get('/admin/orders', [OrderController::class, 'adminIndex']);
    Route::get('/admin/orders/{order}', [OrderController::class, 'adminShow'])->whereNumber('order');
    Route::patch('/admin/orders/{order}/status', [OrderController::class, 'updateStatus']);
    Route::get('/admin/products', [ProductController::class, 'adminIndex']);
    Route::get('/admin/products/{product}/inventory', [ProductController::class, 'inventory'])->whereNumber('product');
    Route::post('/admin/products/{product}/inventory', [ProductController::class, 'adjustInventory'])->whereNumber('product');
    Route::post('/admin/products', [ProductController::class, 'store']);
    Route::put('/admin/products/{product}', [ProductController::class, 'update']);
    Route::delete('/admin/products/{product}', [ProductController::class, 'destroy']);
    Route::get('/admin/promotions', [PromotionController::class, 'index']);
    Route::post('/admin/promotions', [PromotionController::class, 'store']);
    Route::put('/admin/promotions/{promotion}', [PromotionController::class, 'update'])->whereNumber('promotion');
    Route::get('/admin/reports/sales', [SalesReportController::class, 'show']);
    Route::get('/admin/reports/sales.csv', [SalesReportController::class, 'export']);
    Route::post('/products', [ProductController::class, 'store']);
});
