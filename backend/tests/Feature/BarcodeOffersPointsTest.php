<?php

namespace Tests\Feature;

use App\Support\Pos;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Port of test_barcode_offers_points_stocktake in tests/test_pos.py. */
class BarcodeOffersPointsTest extends TestCase
{
    use RefreshDatabase;

    public function test_barcode_offers_points_stocktake(): void
    {
        $T = $this->owner();
        $post = fn (string $p, array $b, int $s = 200) => $this->post_($p, $b, $T, $s);
        $get = fn (string $p) => $this->get_($p, $T);
        $item = $post('items', ['name' => 'Soap', 'price' => 4000, 'mrp' => 4500, 'bulk_qty' => 6000, 'bulk_price' => 3500,
            'offer_price' => 3800, 'category' => 'Personal care', 'opening_stock' => 100000]);
        $code = $item['barcode'];
        $this->assertSame([13, '2', Pos::ean13Check(substr($code, 0, 12))], [strlen($code), $code[0], $code[12]]);
        $this->assertSame('1', Pos::ean13Check('400638133393')); // published EAN-13 example
        $post('items', ['name' => 'Bad', 'price' => 1000, 'offer_price' => 1100], 400);
        $row = collect($get('items'))->firstWhere('id', $item['id']);
        $this->assertSame([3800, 3500], [Pos::bestPrice($row, 1000), Pos::bestPrice($row, 6000)]);

        $this->api('PUT', 'settings', ['loyalty_per100' => '2', 'point_value' => '1'], $T);
        $cust = $post('customers', ['name' => 'Meena'])['id'];
        $sell = fn (string $rid, int $qty, int $price, int $total, array $kw = []) => $post('sales', [
            'request_id' => $rid, 'customer_id' => $cust, 'upi' => $total, 'pay_ref' => 'TXN1',
            'lines' => [['item_id' => $item['id'], 'qty' => $qty, 'price' => $price]]] + $kw);
        $first = $sell('p1', 10000, 3500, 35000);
        $this->assertSame([6, 6], [$first['points_earned'], $first['customer_points']]);
        $post('sales', ['request_id' => 'p2', 'customer_id' => $cust, 'cash' => 0, 'redeem_points' => 99,
            'lines' => [['item_id' => $item['id'], 'qty' => 1000, 'price' => 3800]]], 400);
        $second = $sell('p3', 1000, 3800, 3200, ['redeem_points' => 6]);
        $this->assertSame([3200, 0], [$second['total'], $second['customer_points']]);
        $post("sales/{$second['id']}/returns", ['qty' => [$second['lines'][0]['id'] => 1000], 'reason' => 'x']);
        $this->assertSame(6, $get("customers/{$cust}/loyalty")['points']);
        $post("sales/{$first['id']}/returns", ['qty' => [$first['lines'][0]['id'] => 5000], 'reason' => 'x']);
        $this->assertSame(3, $get("customers/{$cust}/loyalty")['points']);
        $post("sales/{$first['id']}/returns", ['qty' => [$first['lines'][0]['id'] => 5000], 'reason' => 'x']);
        $this->assertSame(0, $get("customers/{$cust}/loyalty")['points']);

        $this->assertSame(1, $post('stocktake', ['counts' => [$item['id'] => 90000]])['changed']);
        $this->assertSame(90000, collect($get('items'))->firstWhere('id', $item['id'])['stock']);
        $this->assertContains('Personal care', array_column($get('reports/analytics')['categories'], 'name'));
        $this->assertTrue(collect($get('reports/daybook')['entries'])->contains(fn ($e) => str_contains($e['ref'], 'TXN1')));
        $this->assertSame(0, $get("customers/{$cust}/profile")['stats']['spent']);
    }
}
