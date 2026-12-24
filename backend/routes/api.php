<?php

use App\Http\Controllers\AdminController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\ItemController;
use App\Http\Controllers\PartyController;
use App\Http\Controllers\SaleController;
use App\Http\Controllers\ShopController;
use App\Http\Controllers\SubscriptionController;
use Illuminate\Support\Facades\Route;

/*
| Kirana POS API. Money is integer paise, quantity is integer thousandths.
| "pos" = logged-in, active user. "owner" = owner role, checked here on the server.
| "plan" = view-only once the subscription has ended; "plan:x" = the plan must include feature x (Support/Features).
| "admin" = the POS provider's console, a separate account from the shop's users.
*/

Route::get('boot', [AuthController::class, 'boot']);
Route::post('setup', [AuthController::class, 'setup']);
Route::post('login', [AuthController::class, 'login']);

Route::middleware('pos')->group(function () {
    Route::get('me', [AuthController::class, 'me']);
    Route::post('logout', [AuthController::class, 'logout']);

    // ---------- works even when the subscription has ended ----------
    Route::get('subscription', [SubscriptionController::class, 'status']);
    Route::post('shift/close', [ShopController::class, 'closeShift']); // the drawer can always be counted
    Route::middleware('owner')->group(function () {
        Route::get('subscription/overview', [SubscriptionController::class, 'overview']);
        Route::post('subscription/quote', [SubscriptionController::class, 'quote']);
        Route::post('subscription/checkout', [SubscriptionController::class, 'checkout']);
        Route::post('subscription/orders/{order}/paid', [SubscriptionController::class, 'submit'])->whereNumber('order');
        Route::post('subscription/orders/{order}/cancel', [SubscriptionController::class, 'cancel'])->whereNumber('order');
        Route::get('subscription/orders/{order}/invoice', [SubscriptionController::class, 'invoice'])->whereNumber('order');
        Route::get('backup', [ShopController::class, 'backup']);
    });
});

Route::middleware(['pos', 'plan'])->group(function () {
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

    Route::get('shift', [ShopController::class, 'shift'])->middleware('plan:register');
    Route::post('shift/open', [ShopController::class, 'openShift'])->middleware('plan:register');
    Route::get('expenses', [ShopController::class, 'expenses'])->middleware('plan:register');
    Route::post('expenses', [ShopController::class, 'storeExpense'])->middleware('plan:register');

    // ---------- owner only ----------
    Route::middleware('owner')->group(function () {
        Route::post('items', [ItemController::class, 'store']);
        Route::put('items/{item}', [ItemController::class, 'update'])->whereNumber('item');
        Route::delete('items/{item}', [ItemController::class, 'destroy'])->whereNumber('item');
        Route::post('items/import', [ItemController::class, 'import'])->middleware('plan:import');
        Route::post('items/{item}/adjust', [ItemController::class, 'adjust'])->whereNumber('item');
        Route::get('items/{item}/history', [ItemController::class, 'history'])->whereNumber('item');
        Route::post('stocktake', [ItemController::class, 'stocktake'])->middleware('plan:stocktake');

        Route::post('sales/{sale}/returns', [SaleController::class, 'return'])->whereNumber('sale');

        Route::get('suppliers', [PartyController::class, 'suppliers'])->middleware('plan:purchase');
        Route::post('suppliers', [PartyController::class, 'storeSupplier'])->middleware('plan:purchase');
        Route::put('suppliers/{supplier}', [PartyController::class, 'updateSupplier'])->whereNumber('supplier')->middleware('plan:purchase');
        Route::get('suppliers/{supplier}/ledger', [PartyController::class, 'supplierLedger'])->whereNumber('supplier')->middleware('plan:purchase');
        Route::post('suppliers/{supplier}/payments', [PartyController::class, 'supplierPay'])->whereNumber('supplier')->middleware('plan:purchase');
        Route::get('purchases', [PartyController::class, 'purchases'])->middleware('plan:purchase');
        Route::post('purchases', [PartyController::class, 'storePurchase'])->middleware('plan:purchase');
        Route::post('purchases/{purchase}/cancel', [PartyController::class, 'cancelPurchase'])->whereNumber('purchase')->middleware('plan:purchase');

        Route::delete('expenses/{expense}', [ShopController::class, 'deleteExpense'])->whereNumber('expense')->middleware('plan:register');
        Route::get('dashboard', [ShopController::class, 'dashboard']);
        Route::get('reports/summary', [ShopController::class, 'report'])->middleware('plan:reports');
        Route::get('reports/analytics', [ShopController::class, 'analytics'])->middleware('plan:analytics');
        Route::get('reports/daybook', [ShopController::class, 'daybook'])->middleware('plan:analytics');
        Route::get('reorder', [ShopController::class, 'reorder'])->middleware('plan:reorder');
        Route::get('expiring', [ShopController::class, 'expiring'])->middleware('plan:reorder');
        Route::post('expiring/{line}/clear', [ShopController::class, 'clearExpiry'])->whereNumber('line')->middleware('plan:reorder');
        Route::get('audit', [ShopController::class, 'audit'])->middleware('plan:audit');

        Route::put('settings', [ShopController::class, 'saveSettings']);
        Route::get('users', [ShopController::class, 'users']);
        Route::post('users', [ShopController::class, 'storeUser']);
        Route::put('users/{user}', [ShopController::class, 'updateUser'])->whereNumber('user');
    });
});

// ---------- the POS provider's admin console ----------
Route::prefix('admin')->group(function () {
    Route::get('boot', [AdminController::class, 'boot']);
    Route::post('setup', [AdminController::class, 'setup']);
    Route::post('login', [AdminController::class, 'login']);

    Route::middleware(['auth:sanctum', 'admin'])->group(function () {
        Route::post('logout', [AdminController::class, 'logout']);
        Route::put('account', [AdminController::class, 'account']);
        Route::get('overview', [AdminController::class, 'overview']);
        Route::get('pulse', [AdminController::class, 'pulse']);
        Route::get('payments', [AdminController::class, 'payments']);
        Route::post('payments/{order}/approve', [AdminController::class, 'approve'])->whereNumber('order');
        Route::post('payments/{order}/reject', [AdminController::class, 'reject'])->whereNumber('order');
        Route::post('subscription', [AdminController::class, 'subscription']);
        Route::get('plans', [AdminController::class, 'plans']);
        Route::post('plans', [AdminController::class, 'savePlan']);
        Route::put('plans/{plan}', [AdminController::class, 'savePlan'])->whereNumber('plan');
        Route::get('coupons', [AdminController::class, 'coupons']);
        Route::post('coupons', [AdminController::class, 'saveCoupon']);
        Route::put('coupons/{coupon}', [AdminController::class, 'saveCoupon'])->whereNumber('coupon');
        Route::get('settings', [AdminController::class, 'settings']);
        Route::put('settings', [AdminController::class, 'saveSettings']);
        Route::post('settings/test-alert', [AdminController::class, 'testPush']);
        Route::get('users', [AdminController::class, 'users']);
        Route::put('users/{user}', [AdminController::class, 'saveUser'])->whereNumber('user');
        Route::get('notifications', [AdminController::class, 'notifications']);
        Route::post('notifications/read', [AdminController::class, 'markRead']);
        Route::get('logs', [AdminController::class, 'logs']);
    });
});
