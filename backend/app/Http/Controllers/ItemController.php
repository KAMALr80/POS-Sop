<?php

namespace App\Http\Controllers;

use App\Services\ItemService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ItemController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return response()->json(ItemService::list($this->user($request)));
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->body($request);
        unset($data['id']);

        return $this->tx(fn () => ItemService::save($this->user($request), $data));
    }

    public function update(Request $request, int $item): JsonResponse
    {
        return $this->tx(fn () => ItemService::save($this->user($request), ['id' => $item] + $this->body($request)));
    }

    public function destroy(Request $request, int $item): JsonResponse
    {
        return $this->tx(fn () => ItemService::delete($this->user($request), $item));
    }

    public function import(Request $request): JsonResponse
    {
        $rows = $this->body($request)['rows'] ?? [];

        return $this->tx(fn () => ItemService::import($this->user($request), is_array($rows) ? $rows : []));
    }

    public function adjust(Request $request, int $item): JsonResponse
    {
        return $this->tx(fn () => ItemService::adjust($this->user($request), $item, $this->body($request)));
    }

    public function history(int $item): JsonResponse
    {
        return response()->json(ItemService::history($item));
    }

    public function stocktake(Request $request): JsonResponse
    {
        $counts = $this->body($request)['counts'] ?? [];

        return $this->tx(fn () => ItemService::stocktake($this->user($request), is_array($counts) ? $counts : []));
    }
}
