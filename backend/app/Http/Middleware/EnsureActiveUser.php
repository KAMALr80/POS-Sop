<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Support\PosError;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Runs after auth:sanctum. A disabled user is logged out at once, whatever token they hold. */
class EnsureActiveUser
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->active) {
            throw new PosError('Please log in again', 401);
        }

        return $next($request);
    }
}
