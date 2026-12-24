<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\AdminService;
use App\Services\Core;
use App\Support\PosError;
use App\Support\SetupCode;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

class AuthController extends Controller
{
    public function boot(Request $request): JsonResponse
    {
        $setup = ! DB::table('users')->exists();

        return response()->json([
            'setup' => $setup,
            'local' => $this->local($request),
            'shop' => Core::settings()['shop_name'],
            // tells two installations on one computer apart (windows\start.ps1); says nothing about the key itself
            'instance' => substr(hash('sha256', (string) config('app.key')), 0, 12),
        ]);
    }

    /**
     * First-time setup. Allowed from the server computer, or from any device with the setup code
     * that `php artisan pos:setup-code` prints (for setting up from a tablet or another computer).
     */
    public function setup(Request $request): JsonResponse
    {
        $data = $this->body($request);
        $key = 'setup:'.$request->ip();
        if (RateLimiter::tooManyAttempts($key, 5)) {
            throw new PosError('Too many wrong attempts. Try again in 1 minute.', 429);
        }
        if (! $this->local($request) && ! SetupCode::check((string) ($data['setup_code'] ?? ''))) {
            RateLimiter::hit($key, 60);
            throw PosError::forbidden('First-time setup must be done on the server computer, or enter the setup code');
        }
        $user = DB::transaction(fn () => AdminService::setup($data), 5);
        SetupCode::forget();

        return response()->json($this->session($user));
    }

    public function login(Request $request): JsonResponse
    {
        $key = 'login:'.$request->ip();
        if (RateLimiter::tooManyAttempts($key, 8)) {
            throw new PosError('Too many wrong attempts. Try again in 1 minute.', 429);
        }
        $data = $this->body($request);
        $name = trim((string) ($data['name'] ?? ''));
        $user = $name === '' ? null : User::query()->where('active', true)
            ->where(fn ($q) => $q->where('name', $name)->orWhere('email', $name))->first();
        if ($user && $user->checkPin((string) ($data['pin'] ?? ''))) {
            RateLimiter::clear($key);

            return response()->json($this->session($user));
        }
        RateLimiter::hit($key, 60);
        throw new PosError('Wrong name or PIN', 401);
    }

    private function session(User $user): array
    {
        $user->tokens()->where('expires_at', '<', now())->delete();
        $token = $user->createToken('pos', ['*'], now()->addMinutes((int) config('sanctum.expiration')));

        return ['token' => $token->plainTextToken, 'user' => $user->toPublic()];
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['user' => $this->user($request)->toPublic()]);
    }

    public function logout(Request $request): JsonResponse
    {
        $this->user($request)->currentAccessToken()?->delete();

        return response()->json(['ok' => true]);
    }
}
