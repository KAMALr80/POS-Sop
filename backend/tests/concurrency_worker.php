<?php

/*
 * One "counter" for ConcurrencyTest: a separate PHP process with its own MySQL connection.
 *   php tests/concurrency_worker.php <worker> <bills> <item_id> <user_id> [request_prefix]
 * Prints a JSON list of the invoice numbers it got.
 */

use App\Models\User;
use App\Services\SaleService;
use Illuminate\Contracts\Console\Kernel;

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

[, $worker, $bills, $itemId, $userId] = $argv;
$prefix = $argv[5] ?? "w{$worker}-";
$user = User::findOrFail((int) $userId);
$out = [];
for ($i = 0; $i < (int) $bills; $i++) {
    $sale = SaleService::create($user, [
        'request_id' => $prefix === 'same' ? 'same-cart' : "{$prefix}{$i}",
        'counter' => "C{$worker}", 'cash' => 10500,
        'lines' => [['item_id' => (int) $itemId, 'qty' => 1000, 'price' => 10500]],
    ]);
    $out[] = $sale['invoice_no'];
}
echo json_encode($out);
