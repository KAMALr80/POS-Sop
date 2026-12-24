<?php

use App\Http\Middleware\EnsureActiveUser;
use App\Http\Middleware\EnsureAdmin;
use App\Http\Middleware\EnsureOwner;
use App\Http\Middleware\EnsurePlan;
use App\Support\PosError;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // The Next.js server forwards browser requests; trust its X-Forwarded-For so request->ip() is the real device.
        $proxies = trim((string) env('TRUSTED_PROXIES', '127.0.0.1,::1'));
        $middleware->trustProxies(at: $proxies === '*' ? '*' : array_map('trim', explode(',', $proxies)));
        $middleware->alias([
            'owner' => EnsureOwner::class,
            'admin' => EnsureAdmin::class,
            'plan' => EnsurePlan::class,
        ]);
        $middleware->group('pos', [
            'auth:sanctum',
            EnsureActiveUser::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontReport([PosError::class]);
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => true);
        $json = fn (string $msg, int $status) => response()->json(['error' => $msg], $status, ['Cache-Control' => 'no-store']);
        $exceptions->render(fn (PosError $e) => $json($e->getMessage(), $e->status));
        $exceptions->render(fn (AuthenticationException $e) => $json('Please log in again', 401));
        $exceptions->render(fn (NotFoundHttpException $e) => $json('Page not found', 404));
        $exceptions->render(fn (MethodNotAllowedHttpException $e) => $json('Page not found', 404));
        $exceptions->render(function (QueryException $e) use ($json) {
            report($e);

            return $json('Server error. See the server log for details.', 500);
        });
        $exceptions->render(function (Throwable $e) use ($json) {
            if ($e instanceof HttpExceptionInterface) {
                return $json($e->getMessage() ?: 'Request not allowed', $e->getStatusCode());
            }
            if ($e instanceof JsonException || $e instanceof TypeError || $e instanceof ValueError) {
                return $json('Invalid data', 400);
            }
            if (config('app.debug')) {
                return null; // full Laravel error page while developing
            }

            return $json('Server error. See the server log for details.', 500);
        });
    })->create();
