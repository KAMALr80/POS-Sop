<?php

namespace App\Http\Middleware;

use App\Models\Admin;
use App\Support\PosError;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Runs after auth:sanctum. Only the provider's admin account; a shop login is refused. */
class EnsureAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->user() instanceof Admin) {
            throw new PosError('Please sign in to the admin console', 401);
        }

        return $next($request);
    }
}
