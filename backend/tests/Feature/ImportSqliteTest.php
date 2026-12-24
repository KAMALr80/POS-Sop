<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PDO;
use Tests\TestCase;

/** pos:import-sqlite with a database made by the real version 1 code (tests/fixtures/make_v1_sample.py). */
class ImportSqliteTest extends TestCase
{
    use RefreshDatabase;

    private function v1(): PDO
    {
        return new PDO('sqlite:'.__DIR__.'/../fixtures/v1_sample.db', null, null, [PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    }

    public function test_version_1_data_moves_over_and_keeps_working(): void
    {
        $this->artisan('pos:import-sqlite', ['path' => __DIR__.'/../fixtures/v1_sample.db'])->assertSuccessful();
        $v1 = $this->v1();
        foreach (['items' => 'items', 'sales' => 'sales', 'sale_lines' => 'sale_lines', 'returns' => 'sale_returns',
            'cust_ledger' => 'customer_ledger', 'sup_ledger' => 'supplier_ledger', 'stock_moves' => 'stock_moves',
            'points' => 'loyalty_points', 'audit' => 'audit_logs', 'purchase_lines' => 'purchase_lines'] as $from => $to) {
            $this->assertSame((int) $v1->query("SELECT COUNT(*) FROM {$from}")->fetchColumn(), DB::table($to)->count(), $to);
        }

        // old PINs still work (and are upgraded to bcrypt on the way)
        $T = $this->post_('login', ['name' => 'malik', 'pin' => '1234'], null)['token'];
        $this->assertStringStartsWith('$2y$', DB::table('users')->where('name', 'Malik')->value('pin_hash'));
        $C = $this->post_('login', ['name' => 'Raju', 'pin' => '5555'], null)['token'];
        $this->post_('login', ['name' => 'Raju', 'pin' => '0000'], null, 401);

        // balances, stock and points are exactly as before
        $cust = DB::table('customers')->where('name', 'Ramesh')->value('id');
        $this->assertSame((int) $v1->query("SELECT SUM(amount) FROM cust_ledger WHERE customer_id={$cust}")->fetchColumn(),
            collect($this->get_('customers', $T))->firstWhere('id', $cust)['balance']);
        $this->assertSame((int) $v1->query("SELECT SUM(points) FROM points WHERE customer_id={$cust}")->fetchColumn(),
            $this->get_("customers/{$cust}/loyalty", $T)['points']);
        $stock = $v1->query('SELECT id, stock FROM items')->fetchAll(PDO::FETCH_KEY_PAIR);
        $this->assertEquals($stock, $this->stock($T));
        $this->assertSame(['earn', 'return'], DB::table('loyalty_points')->where('customer_id', $cust)->whereNotNull('sale_id')
            ->orderBy('id')->pluck('kind')->unique()->values()->all());

        // the next bill and credit note continue the numbering
        $biscuit = DB::table('items')->where('name', 'Biscuit')->value('id');
        $sale = $this->post_('sales', ['request_id' => 'after-import', 'cash' => 1000,
            'lines' => [['item_id' => $biscuit, 'qty' => 1000, 'price' => 1000]]], $C);
        $last = $v1->query('SELECT MAX(invoice_no) FROM sales')->fetchColumn();
        $this->assertSame((int) explode('/', $last)[1] + 1, (int) explode('/', $sale['invoice_no'])[1]);
        $ret = $this->post_("sales/{$sale['id']}/returns", ['qty' => [$sale['lines'][0]['id'] => 1000], 'reason' => 'x'], $T);
        $lastNote = $v1->query('SELECT MAX(note_no) FROM returns')->fetchColumn();
        $this->assertSame((int) explode('/', $lastNote)[1] + 1, (int) explode('/', $ret['note_no'])[1]);

        // the held bill is converted to paise and thousandths and can be resumed
        $held = $this->get_('held', $C)[0];
        $cart = $this->post_("held/{$held['id']}/take", [], $C)['data'];
        $this->assertSame([4450, 2000], [$cart['lines'][0]['price'], $cart['lines'][0]['qty']]);

        // a second import into a database with data is refused
        $this->artisan('pos:import-sqlite', ['path' => __DIR__.'/../fixtures/v1_sample.db'])->assertFailed();
    }

    public function test_changes_still_in_the_wal_file_are_imported_and_the_files_are_left_alone(): void
    {
        // version 1 was closed without a clean shutdown: its last change is only in pos.db-wal
        $dir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'pos-wal-test-'.bin2hex(random_bytes(4));
        mkdir($dir.DIRECTORY_SEPARATOR.'copy', 0700, true);
        copy(__DIR__.'/../fixtures/v1_sample.db', "{$dir}/live.db");
        $live = new PDO("sqlite:{$dir}/live.db");
        $live->exec('PRAGMA journal_mode=WAL');
        $live->exec('PRAGMA wal_autocheckpoint=0');
        $live->exec("UPDATE items SET name = 'Biscuit Gold' WHERE name = 'Biscuit'");
        copy("{$dir}/live.db", "{$dir}/copy/pos.db");
        copy("{$dir}/live.db-wal", "{$dir}/copy/pos.db-wal");
        $live = null;
        $before = [md5_file("{$dir}/copy/pos.db"), md5_file("{$dir}/copy/pos.db-wal")];

        try {
            $this->artisan('pos:import-sqlite', ['path' => "{$dir}/copy/pos.db"])->assertSuccessful();
            $this->assertTrue(DB::table('items')->where('name', 'Biscuit Gold')->exists());
            $this->assertFalse(DB::table('items')->where('name', 'Biscuit')->exists());
            $this->assertSame($before, [md5_file("{$dir}/copy/pos.db"), md5_file("{$dir}/copy/pos.db-wal")]);
            $this->assertSame(['pos.db', 'pos.db-wal'], array_values(array_diff(scandir("{$dir}/copy"), ['.', '..'])));
        } finally {
            foreach (array_merge(glob("{$dir}/copy/*"), glob("{$dir}/*.*")) as $f) {
                @unlink($f);
            }
            @rmdir("{$dir}/copy");
            @rmdir($dir);
        }
    }
}
