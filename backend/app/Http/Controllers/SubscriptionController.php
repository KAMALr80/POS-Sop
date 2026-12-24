<?php

namespace App\Http\Controllers;

use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The shop's side of the subscription. Open even when the plan has ended, so it can be renewed. */
class SubscriptionController extends Controller
{
    public function status(Request $request): JsonResponse
    {
        return response()->json(SubscriptionService::status($this->user($request)));
    }

    public function overview(): JsonResponse
    {
        return response()->json(SubscriptionService::overview());
    }

    public function quote(Request $request): JsonResponse
    {
        return response()->json(SubscriptionService::quote($this->body($request)));
    }

    public function checkout(Request $request): JsonResponse
    {
        return $this->tx(fn () => SubscriptionService::checkout($this->user($request), $this->body($request)));
    }

    public function submit(Request $request, int $order): JsonResponse
    {
        return $this->tx(fn () => SubscriptionService::submit($this->user($request), $order, $this->body($request)));
    }

    public function cancel(int $order): JsonResponse
    {
        return $this->tx(fn () => SubscriptionService::cancel($order));
    }

    public function invoice(int $order): JsonResponse
    {
        return response()->json(SubscriptionService::invoice($order));
    }
}
