<?php

namespace App\Http\Middleware;

use App\Models\User;
use App\Support\PosError;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureOwner
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user instanceof User || ! $user->isOwner()) {
            throw PosError::forbidden();
        }

        return $next($request);
    }
}
