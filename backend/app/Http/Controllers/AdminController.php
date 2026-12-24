<?php

namespace App\Http\Controllers;

use App\Models\Admin;
use App\Services\PlatformService;
use App\Services\SubscriptionService;
use App\Support\PosError;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;

/** The provider's admin console (/admin in the web app). */
class AdminController extends Controller
{
    private const HOURS = 8;

    private function admin(Request $request): Admin
    {
        /** @var Admin */
        return $request->user();
    }

    public function boot(Request $request): JsonResponse
    {
        return response()->json(['setup' => ! Admin::query()->exists(), 'local' => $this->local($request)]);
    }

    public function setup(Request $request): JsonResponse
    {
        if (! $this->local($request)) {
            throw PosError::forbidden('Create the admin account on the server computer, or run "php artisan pos:admin" there');
        }
        $admin = DB::transaction(fn () => PlatformService::setup($this->body($request)), 5);

        return response()->json($this->session($admin));
    }

    public function login(Request $request): JsonResponse
    {
        $key = 'admin-login:'.$request->ip();
        if (RateLimiter::tooManyAttempts($key, 8)) {
            throw new PosError('Too many wrong attempts. Try again in 1 minute.', 429);
        }
        $data = $this->body($request);
        $email = is_string($data['email'] ?? null) ? mb_strtolower(trim($data['email'])) : '';
        $admin = $email === '' ? null : Admin::query()->where('email', $email)->first();
        if (! $admin || ! Hash::check(is_string($data['password'] ?? null) ? $data['password'] : '', $admin->password)) {
            RateLimiter::hit($key, 60);
            throw new PosError('Wrong email or password', 401);
        }
        RateLimiter::clear($key);

        return response()->json($this->session($admin));
    }

    private function session(Admin $admin): array
    {
        $admin->tokens()->where('expires_at', '<', now())->delete();
        $token = $admin->createToken('admin', ['*'], now()->addHours(self::HOURS));

        return ['token' => $token->plainTextToken, 'admin' => $admin->toPublic()];
    }

    public function logout(Request $request): JsonResponse
    {
        $this->admin($request)->currentAccessToken()?->delete();

        return response()->json(['ok' => true]);
    }

    public function account(Request $request): JsonResponse
    {
        return $this->tx(fn () => PlatformService::saveAccount($this->admin($request), $this->body($request)));
    }

    public function overview(): JsonResponse
    {
        return response()->json(PlatformService::overview());
    }

    public function pulse(): JsonResponse
    {
        return response()->json(PlatformService::pulse());
    }

    public function payments(Request $request): JsonResponse
    {
        return response()->json(PlatformService::payments($request->query()));
    }

    public function approve(Request $request, int $order): JsonResponse
    {
        return $this->tx(fn () => PlatformService::approve($this->admin($request), $order));
    }

    public function reject(Request $request, int $order): JsonResponse
    {
        return $this->tx(fn () => PlatformService::reject($this->admin($request), $order, $this->body($request)));
    }

    public function subscription(Request $request): JsonResponse
    {
        return $this->tx(fn () => PlatformService::saveSubscription($this->admin($request), $this->body($request)));
    }

    public function plans(): JsonResponse
    {
        return response()->json(PlatformService::plans());
    }

    public function savePlan(Request $request, int $plan = 0): JsonResponse
    {
        return $this->tx(fn () => PlatformService::savePlan($this->admin($request), $this->body($request), $plan));
    }

    public function coupons(): JsonResponse
    {
        return response()->json(PlatformService::coupons());
    }

    public function saveCoupon(Request $request, int $coupon = 0): JsonResponse
    {
        return $this->tx(fn () => PlatformService::saveCoupon($this->admin($request), $this->body($request), $coupon));
    }

    public function settings(): JsonResponse
    {
        return response()->json(SubscriptionService::platform());
    }

    public function saveSettings(Request $request): JsonResponse
    {
        return $this->tx(fn () => PlatformService::saveSettings($this->admin($request), $this->body($request)));
    }

    public function testPush(): JsonResponse
    {
        return response()->json(PlatformService::testPush());
    }

    public function users(): JsonResponse
    {
        return response()->json(PlatformService::shopUsers());
    }

    public function saveUser(Request $request, int $user): JsonResponse
    {
        return $this->tx(fn () => PlatformService::saveShopUser($this->admin($request), $user, $this->body($request)));
    }

    public function notifications(): JsonResponse
    {
        return response()->json(PlatformService::notifications());
    }

    public function markRead(): JsonResponse
    {
        return $this->tx(fn () => PlatformService::markRead());
    }

    public function logs(): JsonResponse
    {
        return response()->json(PlatformService::logs());
    }
}
