<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\AdminService;
use App\Services\CashService;
use App\Services\ItemService;
use App\Services\PartyService;
use App\Services\PurchaseService;
use App\Services\ReportService;
use App\Services\SaleService;
use App\Services\SubscriptionService;
use App\Support\Pos;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Fills an EMPTY database with a made-up kirana shop and several weeks of trading, so the
 * dashboard and reports can be tried. Every record goes through the same services as the API,
 * with the clock moved back, so stock, ledgers, cost and invoice numbers stay consistent.
 * It refuses to touch a database that already has users: never run it on a real shop.
 */
class DemoData extends Command
{
    protected $signature = 'pos:demo-data {--days=45 : How many days of history, ending today}';

    protected $description = 'Fill an empty database with a demo shop and weeks of made-up sales (for trying the app)';

    /** name, category, brand, unit, hsn, gst %, mrp, price, cost (paise), min stock (milli), popularity, supplier, shelf life days (0 = none) */
    private const ITEMS = [
        ['Wheat Atta 5kg', 'Staples', 'Kheti', 'pcs', '1101', 5, 29500, 27500, 25000, 5000, 6, 0, 0],
        ['Basmati Rice 1kg', 'Staples', 'Kheti', 'pcs', '1006', 5, 14000, 13000, 11500, 6000, 5, 0, 0],
        ['Sugar (loose)', 'Staples', '', 'kg', '1701', 5, 0, 4400, 4000, 10000, 7, 0, 0],
        ['Iodised Salt 1kg', 'Staples', 'Taaza', 'pcs', '2501', 0, 2800, 2700, 2400, 6000, 5, 0, 0],
        ['Toor Dal 1kg', 'Pulses', 'Ghar Ka', 'pcs', '0713', 5, 16000, 14900, 13500, 5000, 4, 0, 0],
        ['Moong Dal 1kg', 'Pulses', 'Ghar Ka', 'pcs', '0713', 5, 14000, 13200, 11800, 4000, 3, 0, 0],
        ['Chana (loose)', 'Pulses', '', 'kg', '0713', 5, 0, 9000, 8000, 5000, 3, 0, 0],
        ['Mustard Oil 1L', 'Oils', 'Sunshine Foods', 'pcs', '1514', 5, 21000, 19500, 17000, 6000, 4, 1, 0],
        ['Sunflower Oil 1L', 'Oils', 'Sunshine Foods', 'pcs', '1512', 5, 18500, 17500, 15500, 6000, 4, 1, 0],
        ['Desi Ghee 500ml', 'Dairy', 'Nirmal', 'pcs', '0405', 12, 33000, 31500, 28500, 3000, 2, 1, 0],
        ['Milk 500ml', 'Dairy', 'Nirmal', 'pkt', '0401', 0, 3000, 3000, 2700, 20000, 9, 3, 0],
        ['Paneer 200g', 'Dairy', 'Nirmal', 'pkt', '0406', 5, 9000, 8500, 7200, 5000, 3, 3, 6],
        ['Bread 400g', 'Bakery', 'Sunrise', 'pcs', '1905', 0, 4500, 4500, 3800, 6000, 5, 3, 0],
        ['Eggs (6 pack)', 'Dairy', '', 'pkt', '0407', 0, 4800, 4800, 4000, 10000, 4, 3, 0],
        ['Glucose Biscuits 200g', 'Snacks', 'Sunrise', 'pcs', '1905', 18, 3000, 3000, 2500, 12000, 6, 2, 70],
        ['Salted Chips 50g', 'Snacks', 'Sunrise', 'pcs', '2005', 12, 2000, 2000, 1600, 15000, 5, 2, 65],
        ['Instant Noodles 70g', 'Snacks', 'Sunrise', 'pcs', '1902', 12, 1500, 1400, 1150, 24000, 6, 2, 150],
        ['Tea 250g', 'Beverages', 'Chai Bagan', 'pcs', '0902', 5, 14500, 13900, 12000, 5000, 4, 0, 0],
        ['Instant Coffee 50g', 'Beverages', 'Chai Bagan', 'pcs', '2101', 18, 17500, 16500, 14500, 3000, 2, 2, 0],
        ['Bathing Soap 100g', 'Personal care', 'Fresh Leaf', 'pcs', '3401', 18, 4500, 4200, 3500, 10000, 5, 2, 0],
        ['Toothpaste 150g', 'Personal care', 'Fresh Leaf', 'pcs', '3306', 18, 9900, 9500, 8000, 5000, 3, 2, 0],
        ['Shampoo Sachet', 'Personal care', 'Fresh Leaf', 'pcs', '3305', 18, 200, 200, 150, 50000, 4, 2, 0],
        ['Coconut Hair Oil 500ml', 'Personal care', 'Fresh Leaf', 'pcs', '1513', 18, 21000, 19900, 16500, 2000, 0, 2, 0],
        ['Detergent Powder 1kg', 'Household', 'Safed', 'pcs', '3402', 18, 13000, 12500, 10500, 4000, 3, 2, 0],
        ['Dishwash Bar 200g', 'Household', 'Safed', 'pcs', '3405', 18, 3500, 3300, 2700, 8000, 3, 2, 0],
        ['Agarbatti Pack', 'Household', 'Safed', 'pcs', '3307', 5, 6000, 5500, 4200, 2000, 0, 2, 0],
        ['Turmeric Powder 100g', 'Spices', 'Masala Ghar', 'pcs', '0910', 5, 3800, 3600, 3000, 5000, 3, 0, 200],
        ['Red Chilli Powder 100g', 'Spices', 'Masala Ghar', 'pcs', '0904', 5, 4500, 4200, 3500, 5000, 3, 0, 200],
    ];

    private const SUPPLIERS = [
        ['Shree Traders', '9822000001'],
        ['Gupta Distributors', '9822000002'],
        ['City Wholesale', '9822000003'],
        ['Nirmal Dairy Agency', '9822000004'],
    ];

    private const CUSTOMERS = [
        ['Ramesh Kumar', '9876543210', 500000], ['Sunita Devi', '9876500011', 300000], ['Mohammed Irfan', '9876500012', 500000],
        ['Priya Sharma', '9876500013', 200000], ['Anil Patil', '9876500014', 1000000], ['Kavita Joshi', '9876500015', 300000],
        ['Rajesh Gupta', '9876500016', 0], ['Fatima Shaikh', '9876500017', 400000],
    ];

    /** relative weight of each opening hour */
    private const HOURS = [8 => 1, 9 => 3, 10 => 4, 11 => 3, 12 => 2, 13 => 1.5, 14 => 1, 15 => 1, 16 => 1.5, 17 => 3, 18 => 4.5, 19 => 5, 20 => 4, 21 => 1.5];

    /** @var array<int, array{id:int, row:array}> */
    private array $items = [];

    private array $suppliers = [];

    private array $customers = [];

    private User $owner;

    private User $asha;

    private User $ravi;

    private int $seq = 0;

    public function handle(): int
    {
        if (DB::table('users')->exists() || DB::table('items')->exists()) {
            $this->error('This database already has data. The demo fills only an empty database; nothing was changed.');

            return self::FAILURE;
        }
        $days = max(7, min(120, (int) $this->option('days')));
        mt_srand(2026);
        $tz = config('app.timezone');
        $today = CarbonImmutable::now($tz)->startOfDay();
        $realNow = CarbonImmutable::now($tz);
        $start = $today->subDays($days - 1);

        try {
            $this->at($start->setTime(8, 0));
            $this->setUp();
            $bar = $this->output->createProgressBar($days);
            for ($n = 0; $n < $days; $n++) {
                $day = $start->addDays($n);
                $isToday = $n === $days - 1;
                DB::transaction(fn () => $this->trade($day, $n, $isToday ? $realNow : null));
                $bar->advance();
            }
            $bar->finish();
            $this->newLine();
            // the owner ticks off old lots on the expiry page; keep only recent ones listed
            $this->at($realNow);
            foreach (ReportService::expiring() as $lot) {
                if ($lot['expiry'] < $today->subDays(2)->toDateString()) {
                    ReportService::expiryClear($lot['id']);
                }
            }
        } finally {
            Carbon::setTestNow();
            CarbonImmutable::setTestNow();
        }
        SubscriptionService::startTrial(); // from today, not from the first made-up day
        $this->info(sprintf('Demo shop ready: %d bills over %d days. Log in as Owner (PIN 1234), Asha (5678) or Ravi (4321).',
            DB::table('sales')->count(), $days));

        return self::SUCCESS;
    }

    private function at(CarbonImmutable $t): void
    {
        Carbon::setTestNow($t);
        CarbonImmutable::setTestNow($t);
    }

    private function rand(): float
    {
        return mt_rand() / mt_getrandmax();
    }

    /** @param array<int|string, float|int> $weights */
    private function pick(array $weights): int|string
    {
        $r = $this->rand() * array_sum($weights);
        foreach ($weights as $k => $w) {
            $r -= $w;
            if ($r <= 0) {
                return $k;
            }
        }

        return array_key_last($weights);
    }

    private function setUp(): void
    {
        DB::transaction(function () {
            $this->owner = AdminService::setup(['name' => 'Owner', 'pin' => '1234', 'shop_name' => 'Demo Kirana Store',
                'gstin' => '27ABCDE1234F1Z5', 'scheme' => 'regular']);
            AdminService::saveSettings($this->owner, ['address' => 'Main Road, Pune', 'phone' => '9800000000', 'state' => 'Maharashtra',
                'upi_id' => 'demoshop@upi', 'footer' => 'Thank you! Visit again.']);
            AdminService::saveUser($this->owner, ['name' => 'Asha', 'pin' => '5678', 'role' => 'cashier']);
            AdminService::saveUser($this->owner, ['name' => 'Ravi', 'pin' => '4321', 'role' => 'cashier']);
            $this->asha = User::where('name', 'Asha')->firstOrFail();
            $this->ravi = User::where('name', 'Ravi')->firstOrFail();
            foreach (self::ITEMS as $k => $r) {
                [$name, $cat, $brand, $unit, $hsn, $gst, $mrp, $price, $cost, $min] = $r;
                $data = ['name' => $name, 'category' => $cat, 'brand' => $brand, 'unit' => $unit, 'hsn' => $hsn, 'gst_rate' => $gst,
                    'mrp' => $mrp, 'price' => $price, 'cost' => $cost, 'min_stock' => $min];
                if ($name === 'Bathing Soap 100g') {
                    $data += ['bulk_qty' => 3000, 'bulk_price' => 4000];
                }
                $this->items[$k] = ['id' => ItemService::save($this->owner, $data)['id'], 'row' => $r];
            }
            foreach (self::SUPPLIERS as [$name, $phone]) {
                $this->suppliers[] = PartyService::saveSupplier($this->owner, ['name' => $name, 'phone' => $phone])['id'];
            }
            foreach (self::CUSTOMERS as [$name, $phone, $limit]) {
                $this->customers[] = ['id' => PartyService::saveCustomer($this->owner, ['name' => $name, 'phone' => $phone, 'credit_limit' => $limit])['id'],
                    'limit' => $limit];
            }
        });
    }

    private function stock(int $k): int
    {
        return (int) DB::table('items')->where('id', $this->items[$k]['id'])->value('stock');
    }

    /** Average sale per day (milli) of an item, from its popularity. */
    private function demand(int $k): int
    {
        $w = $this->items[$k]['row'][10];
        $loose = in_array($this->items[$k]['row'][3], Pos::LOOSE_UNITS, true);

        return (int) round($w * ($loose ? 1600 : ($this->items[$k]['row'][0] === 'Shampoo Sachet' ? 4000 : 1300)));
    }

    /** Reorder from each supplier whatever runs out within a week; the first day stocks the shop. */
    private function restock(CarbonImmutable $day, int $n): void
    {
        foreach ($this->suppliers as $s => $supId) {
            $lines = [];
            foreach ($this->items as $k => $it) {
                $r = $it['row'];
                if ($r[11] !== $s) {
                    continue;
                }
                $dairy = $s === 3;
                $need = $this->demand($k) * ($dairy ? 3 : 7);
                $stock = $this->stock($k);
                if ($n > 0 && $stock > max($need, $r[9])) {
                    continue;
                }
                $want = ($dairy ? 4 : 20) * max($this->demand($k), 1000) + ($r[10] === 0 && $n === 0 ? 12000 : 0) - max($stock, 0);
                if ($r[10] === 0 && $n > 0) {
                    continue;
                }
                $pack = in_array($r[3], Pos::LOOSE_UNITS, true) ? 5000 : ($r[0] === 'Shampoo Sachet' ? 24000 : 6000);
                $qty = max($pack, (int) ceil($want / $pack) * $pack);
                $cost = (int) round($r[8] * (1 + ($this->rand() - 0.4) * 0.05));
                $line = ['item_id' => $it['id'], 'qty' => $qty, 'cost' => min($cost, $r[7])];
                if ($r[12]) {
                    $line['expiry'] = $day->addDays($r[12] + mt_rand(-5, 5))->toDateString();
                }
                $lines[] = $line;
            }
            if (! $lines) {
                continue;
            }
            $this->at($day->setTime(8, 5 + $s * 3));
            $total = array_sum(array_map(fn ($l) => Pos::halfUp($l['qty'] * $l['cost'], 1000), $lines));
            $paid = [0, 0, 50, 100][mt_rand(0, 3)] * Pos::halfUp($total, 100);
            PurchaseService::create($this->owner, ['supplier_id' => $supId, 'bill_no' => sprintf('%s-%03d', ['ST', 'GD', 'CW', 'ND'][$s], ++$this->seq),
                'paid' => $paid, 'mode' => $paid ? ['cash', 'upi', 'bank'][mt_rand(0, 2)] : 'cash', 'lines' => $lines]);
        }
    }

    private function trade(CarbonImmutable $day, int $n, ?CarbonImmutable $until): void
    {
        if ($until && $until < $day->setTime(8, 30)) {
            return; // too early today: the shop has not opened yet
        }
        $this->restock($day, $n);
        $weekend = $day->isWeekend();
        $this->at($day->setTime(8, 30));
        CashService::open($this->asha, ['opening' => 200000]);
        if ($weekend && (! $until || $until >= $day->setTime(17, 30))) {
            $this->at($day->setTime(17, 30));
            CashService::open($this->ravi, ['opening' => 100000]);
        }

        // bill times for the day, busier at weekends and slowly growing
        $count = (int) round(26 + ($weekend ? 12 : 0) + $n * 0.2 + mt_rand(-6, 6));
        $times = [];
        for ($b = 0; $b < $count; $b++) {
            $h = (int) $this->pick(self::HOURS);
            $times[] = $day->setTime($h, mt_rand(0, 59), mt_rand(0, 59));
        }
        sort($times);

        $todayBills = [];
        foreach ($times as $t) {
            if ($until && $t > $until) {
                break;
            }
            $this->at($t);
            $evening = (int) $t->format('G') >= 18;
            $cashier = $weekend && $evening && mt_rand(0, 1) ? $this->ravi : $this->asha;
            $sale = $this->bill($cashier, $cashier === $this->ravi ? 'Counter 2' : 'Counter 1', $n);
            if ($sale) {
                $todayBills[] = $sale;
            }
        }

        // a customer brings something back now and then
        if ($todayBills && mt_rand(0, 5) === 0) {
            $s = $todayBills[array_rand($todayBills)];
            $line = $s['lines'][0];
            $this->at(CarbonImmutable::parse($s['ts'], config('app.timezone'))->addMinutes(mt_rand(20, 90)));
            if (! $until || CarbonImmutable::now() <= $until) {
                SaleService::return($this->owner, $s['id'], ['reason' => ['Damaged pack', 'Wrong item', 'Not needed'][mt_rand(0, 2)],
                    'qty' => [$line['id'] => min($line['qty'], 1000)], 'refund_mode' => 'cash']);
            }
        }

        $this->expenses($day, $until);
        $this->collect($day, $until);
        if ($n % 7 === 6 && ! $until) {
            $this->paySuppliers($day);
        }
        if ($n === 20 && ! $until) {
            // a price change and a breakage, for the audit log
            $this->at($day->setTime(13, 10));
            $k = array_search('Sugar (loose)', array_column(self::ITEMS, 0), true);
            $r = self::ITEMS[$k];
            ItemService::save($this->owner, ['id' => $this->items[$k]['id'], 'name' => $r[0], 'category' => $r[1], 'brand' => $r[2], 'unit' => $r[3],
                'hsn' => $r[4], 'gst_rate' => $r[5], 'mrp' => $r[6], 'price' => 4600, 'min_stock' => $r[9]]);
            $j = array_search('Mustard Oil 1L', array_column(self::ITEMS, 0), true);
            ItemService::adjust($this->owner, $this->items[$j]['id'], ['new_stock' => max(0, $this->stock($j) - 1000), 'reason' => 'breakage']);
        }

        if (! $until) {
            foreach ($weekend ? [$this->asha, $this->ravi] : [$this->asha] as $u) {
                $this->at($day->setTime(22, 5));
                $exp = CashService::shift($u)['current']['cash']['expected'] ?? 0;
                CashService::close($u, ['counted' => mt_rand(0, 14) === 0 ? $exp - 1000 : $exp]);
            }
        }
    }

    /** One customer at the counter: a few items, paid in the usual mix. Returns the bill, or null. */
    private function bill(User $cashier, string $counter, int $n): ?array
    {
        $weights = array_map(fn ($it) => $it['row'][10], $this->items);
        $lines = [];
        $wanted = mt_rand(1, 100) <= 35 ? 1 : mt_rand(2, 6);
        for ($i = 0; $i < $wanted; $i++) {
            $k = (int) $this->pick($weights);
            if (isset($lines[$k])) {
                continue;
            }
            $r = $this->items[$k]['row'];
            $qty = match (true) {
                in_array($r[3], Pos::LOOSE_UNITS, true) => [500, 1000, 1000, 2000, 250][mt_rand(0, 4)],
                $r[0] === 'Shampoo Sachet' => mt_rand(1, 10) * 1000,
                $r[0] === 'Milk 500ml' => mt_rand(1, 4) * 1000,
                default => mt_rand(1, 100) <= 75 ? 1000 : mt_rand(2, 3) * 1000,
            };
            if ($this->stock($k) < $qty) {
                continue;
            }
            $price = (int) DB::table('items')->where('id', $this->items[$k]['id'])->value('price');
            if ($r[0] === 'Bathing Soap 100g' && $qty >= 3000) {
                $price = 4000;
            }
            $lines[$k] = ['item_id' => $this->items[$k]['id'], 'qty' => $qty, 'price' => $price];
        }
        if (! $lines) {
            return null;
        }
        $sub = array_sum(array_map(fn ($l) => Pos::halfUp($l['qty'] * $l['price'], 1000), $lines));
        $discount = $sub > 60000 && mt_rand(0, 24) === 0 ? 1000 : 0;
        $total = Pos::halfUp($sub - $discount, 100) * 100;
        $pay = ['cash' => 0, 'upi' => 0, 'card' => 0, 'credit' => 0];
        $cust = null;
        if (mt_rand(1, 100) <= 18) {
            $c = $this->customers[array_rand($this->customers)];
            $cust = $c['id'];
            $owed = (int) DB::table('customer_ledger')->where('customer_id', $cust)->sum('amount');
            $mode = mt_rand(1, 100) <= 45 && ($c['limit'] === 0 || $owed + $total <= $c['limit']) ? 'credit' : (mt_rand(0, 1) ? 'upi' : 'cash');
        } else {
            $r = mt_rand(1, 100);
            $mode = $r <= 50 - (int) ($n * 0.2) ? 'cash' : ($r <= 93 ? 'upi' : 'card');
        }
        $pay[$mode] = $total;

        return SaleService::create($cashier, ['request_id' => 'demo-'.(++$this->seq), 'counter' => $counter, 'customer_id' => $cust,
            'discount' => $discount, 'lines' => array_values($lines), 'pay_ref' => $mode === 'upi' ? 'UPI'.mt_rand(100000, 999999) : ''] + $pay);
    }

    private function expenses(CarbonImmutable $day, ?CarbonImmutable $until): void
    {
        $list = [[16, 'refreshments', 6000, 'cash', 'Tea for staff']];
        if ($day->dayOfWeek === 1) {
            $list[] = [11, 'transport', 35000, 'cash', 'Auto for stock'];
        }
        if ($day->day === 1) {
            $list[] = [10, 'rent', 1500000, 'bank', 'Shop rent'];
        }
        if ($day->day === 5) {
            $list[] = [12, 'electricity', 280000, 'upi', 'Light bill'];
        }
        foreach ($list as [$h, $cat, $amt, $mode, $note]) {
            $t = $day->setTime($h, mt_rand(0, 59));
            if ($until && $t > $until) {
                continue;
            }
            $this->at($t);
            CashService::addExpense($this->asha, ['category' => $cat, 'amount' => $amt, 'mode' => $mode, 'note' => $note]);
        }
    }

    /** Customers on credit pay back part of what they owe. */
    private function collect(CarbonImmutable $day, ?CarbonImmutable $until): void
    {
        foreach ($this->customers as $c) {
            $owed = (int) DB::table('customer_ledger')->where('customer_id', $c['id'])->sum('amount');
            if ($owed < 20000 || mt_rand(0, 6) !== 0) {
                continue;
            }
            $t = $day->setTime(mt_rand(10, 20), mt_rand(0, 59));
            if ($until && $t > $until) {
                continue;
            }
            $this->at($t);
            $amt = mt_rand(0, 2) ? Pos::halfUp($owed * mt_rand(30, 80), 10000) * 100 : $owed;
            PartyService::customerPay($this->asha, $c['id'], ['amount' => max(100, $amt), 'mode' => mt_rand(0, 1) ? 'cash' : 'upi', 'note' => '']);
        }
    }

    private function paySuppliers(CarbonImmutable $day): void
    {
        foreach ($this->suppliers as $id) {
            $owed = (int) DB::table('supplier_ledger')->where('supplier_id', $id)->sum('amount');
            if ($owed <= 0) {
                continue;
            }
            $this->at($day->setTime(15, mt_rand(0, 59)));
            PartyService::supplierPay($this->owner, $id, ['amount' => Pos::halfUp($owed * 70, 10000) * 100, 'mode' => ['cash', 'upi', 'bank'][mt_rand(0, 2)],
                'note' => 'Part payment']);
        }
    }
}
