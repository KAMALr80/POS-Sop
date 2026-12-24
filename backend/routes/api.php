<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\ItemController;
use App\Http\Controllers\PartyController;
use App\Http\Controllers\SaleController;
use App\Http\Controllers\ShopController;
use Illuminate\Support\Facades\Route;

/*
| Kirana POS API. Money is integer paise, quantity is integer thousandths.
| "pos" = logged-in, active user. "owner" = owner role, checked here on the server.
*/

Route::get('boot', [AuthController::class, 'boot']);
Route::post('setup', [AuthController::class, 'setup']);
Route::post('login', [AuthController::class, 'login']);

Route::middleware('pos')->group(function () {
    Route::get('me', [AuthController::class, 'me']);
    Route::post('logout', [AuthController::class, 'logout']);

    // ---------- open to cashiers ----------
    Route::get('items', [ItemController::class, 'index']);
    Route::get('settings', [ShopController::class, 'settings']);

    Route::get('sales', [SaleController::class, 'index']);
    Route::get('sales/by-invoice', [SaleController::class, 'byInvoice']);
    Route::get('sales/{sale}', [SaleController::class, 'show'])->whereNumber('sale');
    Route::post('sales', [SaleController::class, 'store']);
    Route::get('held', [SaleController::class, 'held']);
    Route::post('held', [SaleController::class, 'hold']);
    Route::post('held/{held}/take', [SaleController::class, 'take'])->whereNumber('held');

    Route::get('customers', [PartyController::class, 'customers']);
    Route::post('customers', [PartyController::class, 'storeCustomer']);
    Route::put('customers/{customer}', [PartyController::class, 'updateCustomer'])->whereNumber('customer');
    Route::get('customers/{customer}/ledger', [PartyController::class, 'customerLedger'])->whereNumber('customer');
    Route::post('customers/{customer}/payments', [PartyController::class, 'customerPay'])->whereNumber('customer');
    Route::get('customers/{customer}/profile', [PartyController::class, 'customerProfile'])->whereNumber('customer');
    Route::get('customers/{customer}/loyalty', [PartyController::class, 'loyalty'])->whereNumber('customer');

    Route::get('shift', [ShopController::class, 'shift']);
    Route::post('shift/open', [ShopController::class, 'openShift']);
    Route::post('shift/close', [ShopController::class, 'closeShift']);
    Route::get('expenses', [ShopController::class, 'expenses']);
    Route::post('expenses', [ShopController::class, 'storeExpense']);

    // ---------- owner only ----------
    Route::middleware('owner')->group(function () {
        Route::post('items', [ItemController::class, 'store']);
        Route::put('items/{item}', [ItemController::class, 'update'])->whereNumber('item');
        Route::delete('items/{item}', [ItemController::class, 'destroy'])->whereNumber('item');
        Route::post('items/import', [ItemController::class, 'import']);
        Route::post('items/{item}/adjust', [ItemController::class, 'adjust'])->whereNumber('item');
        Route::get('items/{item}/history', [ItemController::class, 'history'])->whereNumber('item');
        Route::post('stocktake', [ItemController::class, 'stocktake']);

        Route::post('sales/{sale}/returns', [SaleController::class, 'return'])->whereNumber('sale');

        Route::get('suppliers', [PartyController::class, 'suppliers']);
        Route::post('suppliers', [PartyController::class, 'storeSupplier']);
        Route::put('suppliers/{supplier}', [PartyController::class, 'updateSupplier'])->whereNumber('supplier');
        Route::get('suppliers/{supplier}/ledger', [PartyController::class, 'supplierLedger'])->whereNumber('supplier');
        Route::post('suppliers/{supplier}/payments', [PartyController::class, 'supplierPay'])->whereNumber('supplier');
        Route::get('purchases', [PartyController::class, 'purchases']);
        Route::post('purchases', [PartyController::class, 'storePurchase']);
        Route::post('purchases/{purchase}/cancel', [PartyController::class, 'cancelPurchase'])->whereNumber('purchase');

        Route::delete('expenses/{expense}', [ShopController::class, 'deleteExpense'])->whereNumber('expense');
        Route::get('dashboard', [ShopController::class, 'dashboard']);
        Route::get('reports/summary', [ShopController::class, 'report']);
        Route::get('reports/analytics', [ShopController::class, 'analytics']);
        Route::get('reports/daybook', [ShopController::class, 'daybook']);
        Route::get('reorder', [ShopController::class, 'reorder']);
        Route::get('expiring', [ShopController::class, 'expiring']);
        Route::post('expiring/{line}/clear', [ShopController::class, 'clearExpiry'])->whereNumber('line');
        Route::get('audit', [ShopController::class, 'audit']);

        Route::put('settings', [ShopController::class, 'saveSettings']);
        Route::get('users', [ShopController::class, 'users']);
        Route::post('users', [ShopController::class, 'storeUser']);
        Route::put('users/{user}', [ShopController::class, 'updateUser'])->whereNumber('user');
        Route::get('backup', [ShopController::class, 'backup']);
    });
});
