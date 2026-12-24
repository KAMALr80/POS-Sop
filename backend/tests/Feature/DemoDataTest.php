<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** pos:demo-data fills only an empty database, through the real services, and the reports agree with it. */
class DemoDataTest extends TestCase
{
    use RefreshDatabase;

    public function test_demo_data_is_consistent_and_never_touches_a_used_database(): void
    {
        $this->artisan('pos:demo-data', ['--days' => 7])->assertSuccessful();

        $sales = DB::table('sales')->orderBy('id')->get(['invoice_no', 'ts', 'total', 'cash', 'upi', 'card', 'credit']);
        $this->assertGreaterThan(50, $sales->count());
        $numbers = $sales->map(fn ($s) => (int) explode('/', $s->invoice_no)[1])->all();
        $this->assertSame(range($numbers[0], $numbers[0] + count($numbers) - 1), $numbers, 'invoice numbers are consecutive');
        $times = $sales->pluck('ts')->all();
        $sorted = $times;
        sort($sorted);
        $this->assertSame($sorted, $times, 'bills are numbered in time order');
        foreach ($sales as $s) {
            $this->assertSame((int) $s->total, $s->cash + $s->upi + $s->card + $s->credit);
        }
        $this->assertSame(0, DB::table('items')->where('stock', '<', 0)->count());
        // stock equals the sum of its movements
        foreach (DB::table('items')->get(['id', 'stock']) as $it) {
            $this->assertSame((int) $it->stock, (int) DB::table('stock_moves')->where('item_id', $it->id)->sum('qty'));
        }
        $this->assertLessThanOrEqual(1, DB::table('shifts')->whereNull('closed')->count(), 'only today\'s register can be open');

        // the owner from the demo can log in and the dashboard adds up
        $token = $this->post_('login', ['name' => 'Owner', 'pin' => '1234'], null)['token'];
        $d = $this->get_('dashboard?days=7', $token);
        $this->assertCount(7, $d['days']);
        $this->assertSame(array_sum(array_column($d['days'], 'total')), $d['period_total']);
        $this->assertSame(
            (int) DB::table('sales')->sum('total') - (int) DB::table('sale_returns')->sum('total'),
            $d['period_total'],
        );

        // a second run refuses and changes nothing
        $before = DB::table('sales')->count();
        $this->artisan('pos:demo-data')->assertFailed();
        $this->assertSame($before, DB::table('sales')->count());
    }
}
