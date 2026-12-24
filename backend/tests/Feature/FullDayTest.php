<?php

namespace Tests\Feature;

use App\Services\BackupService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Port of test_0_full_day in tests/test_pos.py (rupees there are paise here, units are thousandths). */
class FullDayTest extends TestCase
{
    use RefreshDatabase;

    public function test_full_day(): void
    {
        $T = $this->post_('setup', ['name' => 'Malik', 'pin' => '1234', 'gstin' => '27ABCDE1234F1Z5'], null)['token'];
        $this->post_('setup', ['name' => 'x', 'pin' => '1234'], null, 403);
        $post = fn (string $p, array $b, int $s = 200, ?string $t = null) => $this->post_($p, $b, $t ?? $T, $s);
        $get = fn (string $p, int $s = 200, ?string $t = null) => $this->get_($p, $t ?? $T, $s);

        $a = $post('items', ['name' => 'Biscuit', 'barcode' => '890100', 'price' => 10500, 'mrp' => 11000, 'cost' => 8400,
            'gst_rate' => 5, 'hsn' => '1905', 'opening_stock' => 100000])['id'];
        $b = $post('items', ['name' => 'Cheeni loose', 'unit' => 'kg', 'price' => 4450, 'opening_stock' => 50000])['id'];
        $post('items', ['name' => 'Mehenga', 'price' => 12000, 'mrp' => 10000], 400);
        $post('items', ['name' => 'Dup', 'price' => 100, 'barcode' => '890100'], 400);
        $cust = $post('customers', ['name' => 'Ramesh', 'phone' => '9876543210', 'opening' => 5000])['id'];

        $bill = ['request_id' => 'r1', 'lines' => [['item_id' => $a, 'qty' => 2000, 'price' => 10500], ['item_id' => $b, 'qty' => 1250, 'price' => 4450]],
            'discount' => 0, 'cash' => 16600, 'customer_id' => $cust, 'credit' => 10000];
        $s = $post('sales', $bill);
        // 210.00 + 55.63 = 265.63 -> 266.00
        $this->assertSame([26563, 26600, 37], [$s['subtotal'], $s['total'], $s['roundoff']]);
        $this->assertSame([500, 500, 25563], [$s['cgst'], $s['sgst'], $s['taxable']]);
        $this->assertStringEndsWith('/000001', $s['invoice_no']);
        $this->assertSame($s['id'], $post('sales', $bill)['id'], 'a retry must not bill twice');
        $post('sales', ['discount' => 100] + $bill, 409);
        $post('sales', ['request_id' => 'r2', 'cash' => 100] + $bill, 400);
        $this->assertSame([$a => 98000, $b => 48750], $this->stock($T));

        // partial return reduces credit first; returning the rest matches the total exactly
        [$lineA, $lineB] = [$s['lines'][0]['id'], $s['lines'][1]['id']];
        $r1 = $post("sales/{$s['id']}/returns", ['qty' => [$lineA => 1000], 'reason' => 'kharab']);
        $this->assertSame([10500, 10500, 0], [$r1['total'], $r1['credit'], $r1['cash']]);
        $post("sales/{$s['id']}/returns", ['qty' => [$lineA => 2000], 'reason' => 'x'], 400);
        $r2 = $post("sales/{$s['id']}/returns", ['qty' => [$lineA => 1000, $lineB => 1250], 'reason' => 'cancel']);
        $this->assertSame($s['total'], $r1['total'] + $r2['total']);
        $this->assertSame([$a => 100000, $b => 50000], $this->stock($T));
        $rep = $get('reports/summary');
        $this->assertSame([0, 0, 0], [$rep['profit'], array_sum(array_column($rep['gst'], 'amount')), end($rep['gst'])['cgst']]);

        // purchase, weighted average cost, supplier ledger
        $sup = $post('suppliers', ['name' => 'Gupta Traders'])['id'];
        $p = $post('purchases', ['supplier_id' => $sup, 'bill_no' => 'G1', 'paid' => 50000, 'lines' => [['item_id' => $a, 'qty' => 100000, 'cost' => 9000]]]);
        $this->assertSame(900000 - 50000, $get('suppliers')[0]['balance']);
        $item = collect($get('items'))->firstWhere('id', $a);
        $this->assertSame([8700, 200000], [$item['cost'], $item['stock']]);
        $post('purchases', ['supplier_id' => $sup, 'bill_no' => 'G1', 'lines' => [['item_id' => $a, 'qty' => 1000, 'cost' => 100]]], 400);
        $post("purchases/{$p['id']}/cancel", []);

        // cashier permissions
        $post('users', ['name' => 'Raju', 'pin' => '5555', 'role' => 'cashier']);
        $C = $this->post_('login', ['name' => 'raju', 'pin' => '5555'], null)['token'];
        $this->assertArrayNotHasKey('cost', $get('items', 200, $C)[0]);
        $get('reports/summary', 403, $C);
        $post('items', ['name' => 'z', 'price' => 100], 403, $C);
        $this->get_('items', null, 401);

        // CSV import: nothing is saved if any row is wrong
        $post('items/import', ['rows' => [['name' => 'Naya', 'price' => '10'], ['name' => 'Bad', 'price' => 'abc']]], 400);
        $this->assertCount(2, $get('items'));

        // 80 bills in a row: numbers consecutive, stock correct (true parallel counters: ConcurrencyTest)
        $before = collect($get('items'))->firstWhere('id', $a)['stock'];
        $numbers = [];
        for ($n = 0; $n < 80; $n++) {
            $numbers[] = $post('sales', ['request_id' => "c{$n}", 'counter' => 'C'.($n % 8), 'cash' => 10500,
                'lines' => [['item_id' => $a, 'qty' => 1000, 'price' => 10500]]])['invoice_no'];
        }
        $this->assertSame(range(2, 81), array_map(fn ($x) => (int) explode('/', $x)[1], $numbers));
        $this->assertSame($before - 80000, collect($get('items'))->firstWhere('id', $a)['stock']);

        config(['pos.backup_dir' => sys_get_temp_dir().DIRECTORY_SEPARATOR.'pos-test-backups']);
        $path = BackupService::create('test');
        $this->assertGreaterThan(1000, filesize($path));
        $this->assertStringContainsString('INSERT INTO `sales`', file_get_contents($path));
        @unlink($path);
    }
}
