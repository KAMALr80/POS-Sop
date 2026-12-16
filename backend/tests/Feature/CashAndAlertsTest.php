<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Port of test_galla_expenses_alerts in tests/test_pos.py. */
class CashAndAlertsTest extends TestCase
{
    use RefreshDatabase;

    public function test_register_expenses_and_alerts(): void
    {
        $T = $this->owner();
        $post = fn (string $p, array $b, int $s = 200, ?string $t = null) => $this->post_($p, $b, $t ?? $T, $s);
        $get = fn (string $p, int $s = 200, ?string $t = null) => $this->get_($p, $t ?? $T, $s);
        $post('users', ['name' => 'Sonu', 'pin' => '7777', 'role' => 'cashier']);
        $C = $this->post_('login', ['name' => 'Sonu', 'pin' => '7777'], null)['token'];
        $item = $post('items', ['name' => 'Doodh', 'price' => 3000, 'min_stock' => 5000, 'opening_stock' => 6000])['id'];
        $post('shift/open', ['opening' => 50000], 200, $C);
        $post('shift/open', ['opening' => 100], 400, $C);
        $post('sales', ['request_id' => 'g1', 'cash' => 9000, 'lines' => [['item_id' => $item, 'qty' => 3000, 'price' => 3000]]], 200, $C);
        $post('expenses', ['amount' => 4000, 'category' => 'refreshments', 'mode' => 'cash'], 200, $C);
        $post('expenses', ['amount' => 10000, 'category' => 'electricity', 'mode' => 'upi'], 200, $C);
        $this->assertSame(55000, $get('shift', 200, $C)['current']['cash']['expected']);
        $this->assertSame(-1000, $post('shift/close', ['counted' => 54000], 200, $C)['difference']);
        $this->assertContains('register difference', array_column($get('audit'), 'action'));
        $get('audit', 403, $C);
        $get('dashboard', 403, $C);
        $r = collect($get('reorder'))->firstWhere('name', 'Doodh');
        $this->assertSame([3000, true], [$r['stock'], $r['order'] > 0]);
        $sup = $post('suppliers', ['name' => 'Dairy'])['id'];
        $post('purchases', ['supplier_id' => $sup, 'lines' => [['item_id' => $item, 'qty' => 5000, 'cost' => 2500, 'expiry' => '2020-01-01']]]);
        $lot = $get('expiring')[0];
        $this->assertSame('Doodh', $lot['name']);
        $post("expiring/{$lot['id']}/clear", []);
        $this->assertSame([], $get('expiring'));
        $this->api('PUT', 'settings', ['upi_id' => 'galat'], $T, 400);
        $this->assertGreaterThanOrEqual(9000, $get('dashboard')['today']);
        $this->assertGreaterThanOrEqual(14000, $get('reports/summary')['expenses']);

        // a cashier sees only their own expenses and register history
        $this->assertCount(2, $get('expenses', 200, $C));
        $post('expenses', ['amount' => 500, 'category' => 'other'], 200);
        $this->assertCount(2, $get('expenses', 200, $C));
        $this->assertCount(3, $get('expenses'));
        $this->api('DELETE', 'expenses/1', null, $C, 403);
    }
}
