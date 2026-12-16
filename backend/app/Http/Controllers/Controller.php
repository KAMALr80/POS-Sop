<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

abstract class Controller
{
    /** One request = one transaction, retried on deadlock. The reply is sent only after commit. */
    protected function tx(callable $fn): JsonResponse
    {
        return response()->json(DB::transaction($fn, 5));
    }

    protected function user(Request $request): User
    {
        /** @var User */
        return $request->user();
    }

    /** JSON body as an array (an empty or non-object body is an empty array). */
    protected function body(Request $request): array
    {
        $data = $request->json()->all();

        return is_array($data) ? $data : [];
    }
}
