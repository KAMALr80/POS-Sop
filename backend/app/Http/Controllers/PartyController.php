<?php

namespace App\Http\Controllers;

use App\Services\PartyService;
use App\Services\PurchaseService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Customers, suppliers and purchases. */
class PartyController extends Controller
{
    public function customers(): JsonResponse
    {
        return response()->json(PartyService::customers());
    }

    public function storeCustomer(Request $request): JsonResponse
    {
        return $this->tx(fn () => PartyService::saveCustomer($this->user($request), $this->body($request)));
    }

    public function updateCustomer(Request $request, int $customer): JsonResponse
    {
        return $this->tx(fn () => PartyService::saveCustomer($this->user($request), $this->body($request), $customer));
    }

    public function customerLedger(int $customer): JsonResponse
    {
        return response()->json(PartyService::customerLedger($customer));
    }

    public function customerPay(Request $request, int $customer): JsonResponse
    {
        return $this->tx(fn () => PartyService::customerPay($this->user($request), $customer, $this->body($request)));
    }

    public function customerProfile(int $customer): JsonResponse
    {
        return response()->json(PartyService::customerProfile($customer));
    }

    public function loyalty(int $customer): JsonResponse
    {
        return response()->json(PartyService::loyalty($customer));
    }

    public function suppliers(): JsonResponse
    {
        return response()->json(PartyService::suppliers());
    }

    public function storeSupplier(Request $request): JsonResponse
    {
        return $this->tx(fn () => PartyService::saveSupplier($this->user($request), $this->body($request)));
    }

    public function updateSupplier(Request $request, int $supplier): JsonResponse
    {
        return $this->tx(fn () => PartyService::saveSupplier($this->user($request), $this->body($request), $supplier));
    }

    public function supplierLedger(int $supplier): JsonResponse
    {
        return response()->json(PartyService::supplierLedger($supplier));
    }

    public function supplierPay(Request $request, int $supplier): JsonResponse
    {
        return $this->tx(fn () => PartyService::supplierPay($this->user($request), $supplier, $this->body($request)));
    }

    public function purchases(): JsonResponse
    {
        return response()->json(PurchaseService::list());
    }

    public function storePurchase(Request $request): JsonResponse
    {
        return $this->tx(fn () => PurchaseService::create($this->user($request), $this->body($request)));
    }

    public function cancelPurchase(Request $request, int $purchase): JsonResponse
    {
        return $this->tx(fn () => PurchaseService::cancel($this->user($request), $purchase));
    }
}
