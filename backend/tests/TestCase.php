<?php

namespace Tests;

use App\Models\User;
use App\Services\Core;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Testing\TestResponse;

abstract class TestCase extends BaseTestCase
{
    /** Call the API like a counter would: JSON in, JSON out, bearer token. Asserts the status. */
    protected function api(string $method, string $uri, ?array $body = null, ?string $token = null, int $status = 200): array
    {
        // the auth guard caches the user between requests inside one test; every call must start fresh
        $this->app['auth']->forgetGuards();
        $headers = ['Accept' => 'application/json'];
        if ($token !== null) {
            $headers['Authorization'] = 'Bearer '.$token;
        }
        /** @var TestResponse $r */
        $r = $this->json($method, '/api/'.ltrim($uri, '/'), $body ?? [], $headers);
        $this->assertSame($status, $r->status(), "{$method} {$uri}: ".$r->getContent());

        return $r->json() ?? [];
    }

    protected function get_(string $uri, ?string $token, int $status = 200): array
    {
        return $this->api('GET', $uri, null, $token, $status);
    }

    protected function post_(string $uri, array $body, ?string $token, int $status = 200): array
    {
        return $this->api('POST', $uri, $body, $token, $status);
    }

    /** Owner "Malik" with a GSTIN, created directly (like the Python tests do). Returns a token. */
    protected function owner(string $name = 'Malik', string $pin = '1234'): string
    {
        if (! DB::table('users')->where('name', $name)->exists()) {
            Core::ensureSettings();
            User::create(['name' => $name, 'role' => 'owner', 'pin_hash' => Hash::make($pin), 'active' => true]);
            DB::table('settings')->where('key', 'gstin')->update(['value' => '27ABCDE1234F1Z5']);
        }

        return $this->post_('login', ['name' => $name, 'pin' => $pin], null)['token'];
    }

    protected function stock(string $token): array
    {
        return collect($this->get_('items', $token))->pluck('stock', 'id')->all();
    }
}
