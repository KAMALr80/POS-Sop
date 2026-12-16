<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * 240 random bills and their partial returns, first run through the Python app (logic.py) by
 * tests/fixtures/make_golden.py. Every total, round-off, GST split, line amount, refund and
 * credit adjustment must come out the same here, paisa for paisa.
 */
class BillingParityTest extends TestCase
{
    use RefreshDatabase;

    public static function schemes(): array
    {
        return [['regular'], ['composition']];
    }

    #[DataProvider('schemes')]
    public function test_bills_and_returns_match_python(string $scheme): void
    {
        $golden = json_decode(file_get_contents(__DIR__.'/../fixtures/golden.json'), true);
        $set = collect($golden['bills'])->firstWhere('scheme', $scheme);
        $T = $this->owner();
        $this->api('PUT', 'settings', ['scheme' => $scheme, 'loyalty_per100' => '0'], $T);
        $ids = [];
        foreach ($set['items'] as $it) {
            $ids[$it['key']] = $this->post_('items', ['name' => $it['name'], 'unit' => $it['unit'], 'gst_rate' => $it['gst_rate'],
                'mrp' => $it['mrp'], 'price' => $it['price'], 'cost' => $it['cost'], 'hsn' => '1905', 'opening_stock' => 100000000], $T)['id'];
        }
        $cust = $this->post_('customers', ['name' => "{$scheme} cust"], $T)['id'];
        $checked = 0;
        foreach ($set['cases'] as $n => $case) {
            $req = ['request_id' => "{$scheme}-{$n}", 'discount' => $case['discount'], 'cash' => $case['cash'], 'credit' => $case['credit'],
                'lines' => array_map(fn ($l) => ['item_id' => $ids[$l['key']], 'qty' => $l['qty'], 'price' => $l['price']], $case['lines'])];
            if ($case['credit']) {
                $req['customer_id'] = $cust;
            }
            $s = $this->post_('sales', $req, $T);
            $this->assertSame($case['sale'], array_intersect_key($s, $case['sale']), "bill {$n}");
            $this->assertSame($case['sale_lines'], array_map(fn ($l) => array_intersect_key($l, array_flip(['amount', 'taxable', 'cgst', 'sgst'])), $s['lines']), "bill {$n} lines");
            foreach ($case['returns'] as $k => $ret) {
                $qty = [];
                foreach ($ret['qty'] as $idx => $q) {
                    $qty[$s['lines'][(int) $idx]['id']] = $q;
                }
                $r = $this->post_("sales/{$s['id']}/returns", ['qty' => $qty, 'reason' => 'test', 'refund_mode' => 'cash'], $T);
                $this->assertSame($ret['result'], array_intersect_key($r, $ret['result']), "bill {$n} return {$k}");
                $row = \DB::table('sale_returns')->where('note_no', $r['note_no'])->first();
                $this->assertSame([$ret['taxable'], $ret['cgst']], [(int) $row->taxable, (int) $row->cgst], "bill {$n} return {$k} tax");
                $lines = \DB::table('return_lines')->where('return_id', $row->id)->orderBy('id')->get(['qty', 'amount', 'taxable', 'cgst', 'cost'])
                    ->map(fn ($x) => array_map('intval', (array) $x))->all();
                $this->assertSame($ret['lines'], $lines, "bill {$n} return {$k} lines");
                $checked++;
            }
        }
        $this->assertGreaterThan(50, $checked, 'enough returns were compared');
    }
}
