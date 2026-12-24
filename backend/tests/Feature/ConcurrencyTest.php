<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Core;
use App\Services\ItemService;
use App\Services\SubscriptionService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Several counters billing at the same moment, each in its own PHP process and MySQL connection.
 * Uses committed data (no RefreshDatabase transaction) and empties the tables afterwards.
 */
class ConcurrencyTest extends TestCase
{
    private User $user;

    private int $item;

    protected function setUp(): void
    {
        parent::setUp();
        Artisan::call('migrate', ['--force' => true]);
        $this->wipe();
        Core::ensureSettings();
        DB::table('settings')->where('key', 'gstin')->update(['value' => '27ABCDE1234F1Z5']);
        $this->user = User::create(['name' => 'Malik', 'role' => 'owner', 'pin_hash' => Hash::make('1234'), 'active' => true]);
        $this->item = DB::transaction(fn () => ItemService::save($this->user,
            ['name' => 'Biscuit', 'price' => 10500, 'gst_rate' => 5, 'opening_stock' => 1000000]))['id'];
    }

    protected function tearDown(): void
    {
        $this->wipe();
        parent::tearDown();
    }

    private function wipe(): void
    {
        DB::statement('SET FOREIGN_KEY_CHECKS=0');
        foreach (DB::select("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'") as $t) {
            $name = array_values((array) $t)[0];
            if ($name !== 'migrations') {
                DB::table($name)->truncate();
            }
        }
        DB::statement('SET FOREIGN_KEY_CHECKS=1');
        SubscriptionService::ensureDefaults(); // the migration made these rows
    }

    /** Start $workers processes at once; return what each printed. */
    private function counters(int $workers, int $bills, string $prefix = ''): array
    {
        $env = getenv() + $_ENV;
        $procs = [];
        for ($w = 0; $w < $workers; $w++) {
            $cmd = [PHP_BINARY, base_path('tests/concurrency_worker.php'), (string) $w, (string) $bills,
                (string) $this->item, (string) $this->user->id, ...($prefix ? [$prefix] : [])];
            $p = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, base_path(),
                array_filter($env, fn ($v) => is_string($v)));
            $procs[] = [$p, $pipes];
        }
        $out = [];
        foreach ($procs as [$p, $pipes]) {
            $stdout = stream_get_contents($pipes[1]);
            $stderr = stream_get_contents($pipes[2]);
            $code = proc_close($p);
            $this->assertSame(0, $code, "worker failed: {$stderr} {$stdout}");
            $out[] = json_decode($stdout, true);
        }

        return $out;
    }

    public function test_eight_counters_get_consecutive_numbers_and_correct_stock(): void
    {
        $numbers = array_merge(...$this->counters(8, 10));
        $this->assertCount(80, $numbers);
        $seq = array_map(fn ($n) => (int) explode('/', $n)[1], $numbers);
        sort($seq);
        $this->assertSame(range(1, 80), $seq, 'no gaps, no duplicates');
        $this->assertSame(1000000 - 80000, (int) DB::table('items')->where('id', $this->item)->value('stock'));
        $this->assertSame(80, DB::table('sales')->count());
        $this->assertSame(80 * 10500, (int) DB::table('sales')->sum('total'));
        $this->assertSame(80, DB::table('stock_moves')->where('reason', 'sale')->count());
    }

    public function test_the_same_cart_sent_from_four_places_bills_once(): void
    {
        $results = $this->counters(4, 1, 'same');
        $this->assertSame(1, DB::table('sales')->count());
        $this->assertCount(1, array_unique(array_merge(...$results)));
        $this->assertSame(1000000 - 1000, (int) DB::table('items')->where('id', $this->item)->value('stock'));
    }
}
