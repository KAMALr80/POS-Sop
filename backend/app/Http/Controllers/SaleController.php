<?php

namespace App\Http\Controllers;

use App\Services\SaleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SaleController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return response()->json(SaleService::list($request->query()));
    }

    public function show(Request $request, int $sale): JsonResponse
    {
        return response()->json(SaleService::get($this->user($request), $sale));
    }

    public function byInvoice(Request $request): JsonResponse
    {
        $id = SaleService::idByInvoice((string) $request->query('no', ''));

        return response()->json(SaleService::get($this->user($request), $id));
    }

    /** Has its own transaction handling (idempotent, retried on deadlock). */
    public function store(Request $request): JsonResponse
    {
        return response()->json(SaleService::create($this->user($request), $this->body($request)));
    }

    public function return(Request $request, int $sale): JsonResponse
    {
        return $this->tx(fn () => SaleService::return($this->user($request), $sale, $this->body($request)));
    }

    public function held(): JsonResponse
    {
        return response()->json(SaleService::heldList());
    }

    public function hold(Request $request): JsonResponse
    {
        return $this->tx(fn () => SaleService::hold($this->body($request)));
    }

    public function take(int $held): JsonResponse
    {
        return $this->tx(fn () => SaleService::take($held));
    }
}
