<?php

namespace App\Http\Middleware;

use App\Services\SubscriptionService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The subscription gate. Without a parameter: once the plan has ended (after the grace days) or is
 * suspended, the shop is view-only, so anything but GET is refused. With a parameter: the plan must
 * include that feature. Both answer 402 with a message for the person at the counter.
 */
class EnsurePlan
{
    public function handle(Request $request, Closure $next, ?string $feature = null): Response
    {
        if ($feature !== null) {
            SubscriptionService::needFeature($feature);
        } elseif (! $request->isMethodSafe()) {
            SubscriptionService::needActive();
        }

        return $next($request);
    }
}
