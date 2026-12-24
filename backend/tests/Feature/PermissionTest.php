<?php

namespace Tests\Feature;

use App\Support\SetupCode;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/** Permissions are enforced by the server on every route, not by hiding buttons. */
class PermissionTest extends TestCase
{
    use RefreshDatabase;

    private function apiRoutes(): array
    {
        $out = [];
        foreach (Route::getRoutes() as $route) {
            if (! str_starts_with($route->uri(), 'api/')) {
                continue;
            }
            $uri = preg_replace('/\{[^}]+\}/', '1', substr($route->uri(), 4));
            foreach (array_diff($route->methods(), ['HEAD']) as $method) {
                $out[] = [$method, $uri, $route->gatherMiddleware()];
            }
        }

        return $out;
    }

    public function test_every_owner_route_refuses_a_cashier(): void
    {
        $T = $this->owner();
        $this->post_('users', ['name' => 'Raju', 'pin' => '5555', 'role' => 'cashier'], $T);
        $C = $this->post_('login', ['name' => 'Raju', 'pin' => '5555'], null)['token'];
        $ownerRoutes = 0;
        foreach ($this->apiRoutes() as [$method, $uri, $middleware]) {
            if (in_array('owner', $middleware, true)) {
                $this->api($method, $uri, $method === 'GET' ? null : [], $C, 403);
                $ownerRoutes++;
            }
        }
        $this->assertGreaterThanOrEqual(30, $ownerRoutes);
    }

    public function test_every_private_route_needs_a_login(): void
    {
        foreach ($this->apiRoutes() as [$method, $uri, $middleware]) {
            if (in_array('pos', $middleware, true) || in_array('admin', $middleware, true)) {
                $this->api($method, $uri, $method === 'GET' ? null : [], 'not-a-token', 401);
            }
        }
        $this->get_('boot', null);
    }

    public function test_admin_routes_refuse_every_shop_login(): void
    {
        $T = $this->owner();
        $n = 0;
        foreach ($this->apiRoutes() as [$method, $uri, $middleware]) {
            if (str_starts_with($uri, 'admin/') && ! in_array($uri, ['admin/boot', 'admin/setup', 'admin/login'], true)) {
                $this->assertContains('admin', $middleware, $uri);
                $this->api($method, $uri, $method === 'GET' ? null : [], $T, 401);
                $n++;
            }
        }
        $this->assertGreaterThanOrEqual(20, $n);
    }

    public function test_disabled_user_and_new_pin_end_the_session(): void
    {
        $T = $this->owner();
        $this->post_('users', ['name' => 'Raju', 'pin' => '5555', 'role' => 'cashier'], $T);
        $C = $this->post_('login', ['name' => 'Raju', 'pin' => '5555'], null)['token'];
        $raju = collect($this->get_('users', $T))->firstWhere('name', 'Raju')['id'];
        $this->get_('items', $C);
        $this->api('PUT', "users/{$raju}", ['role' => 'cashier', 'active' => 0], $T);
        $this->get_('items', $C, 401);
        $this->post_('login', ['name' => 'Raju', 'pin' => '5555'], null, 401);
        $this->api('PUT', "users/{$raju}", ['role' => 'cashier', 'active' => 1, 'pin' => '9999'], $T);
        $this->post_('login', ['name' => 'Raju', 'pin' => '5555'], null, 401);
        $this->post_('login', ['name' => 'Raju', 'pin' => '9999'], null);
        // the owner cannot lock themselves out
        $me = collect($this->get_('users', $T))->firstWhere('name', 'Malik')['id'];
        $this->api('PUT', "users/{$me}", ['role' => 'cashier', 'active' => 1], $T, 400);
    }

    public function test_cashier_limits_inside_open_routes(): void
    {
        $T = $this->owner();
        $this->post_('users', ['name' => 'Raju', 'pin' => '5555', 'role' => 'cashier'], $T);
        $C = $this->post_('login', ['name' => 'Raju', 'pin' => '5555'], null)['token'];
        // opening credit and credit limit are owner decisions
        $this->post_('customers', ['name' => 'X', 'opening' => 5000], $C, 403);
        $id = $this->post_('customers', ['name' => 'Y', 'credit_limit' => 99900], $C)['id'];
        $this->assertSame(0, collect($this->get_('customers', $C))->firstWhere('id', $id)['credit_limit']);
    }

    public function test_login_is_throttled_after_eight_wrong_pins(): void
    {
        $this->owner();
        for ($i = 0; $i < 8; $i++) {
            $this->post_('login', ['name' => 'Malik', 'pin' => '0000'], null, 401);
        }
        $this->post_('login', ['name' => 'Malik', 'pin' => '1234'], null, 429);
    }

    public function test_setup_from_another_device_needs_the_code(): void
    {
        $this->app['auth']->forgetGuards();
        $r = $this->withServerVariables(['REMOTE_ADDR' => '192.168.1.50'])->postJson('/api/setup', ['name' => 'Evil', 'pin' => '1234']);
        $r->assertStatus(403);
        $code = SetupCode::get();
        $r = $this->withServerVariables(['REMOTE_ADDR' => '192.168.1.50'])
            ->postJson('/api/setup', ['name' => 'Owner', 'pin' => '1234', 'setup_code' => $code, 'shop_name' => 'Sharma Store']);
        $r->assertOk();
        $this->assertSame('Sharma Store', $this->getJson('/api/boot')->json('shop'));
    }
}
