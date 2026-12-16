<?php

namespace App\Console\Commands;

use App\Support\Pos;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use PDO;

/**
 * Move a version 1 database (data/pos.db, SQLite) into MySQL.
 *
 *   php artisan pos:import-sqlite ../data/pos.db
 *
 * Ids, invoice numbers, ledgers, stock history and PINs are kept. Users keep their PIN: the old
 * hash is checked on their first login and then replaced. Nothing is written unless every table imports.
 *
 * It reads a private copy of pos.db and pos.db-wal (version 1 keeps its latest changes in the -wal file
 * until it closes cleanly), so the original files are never touched and a read-only folder works.
 */
class ImportSqlite extends Command
{
    protected $signature = 'pos:import-sqlite {path : Path to the version 1 pos.db}
        {--fresh : Empty the MySQL database first (asks to confirm)}
        {--force : Do not ask for confirmation}';

    protected $description = 'Import a version 1 SQLite database (data/pos.db) into MySQL';

    private ?PDO $src = null;

    /** v1 table => v2 table, in an order that satisfies the foreign keys */
    private const TABLES = [
        'settings' => 'settings', 'users' => 'users', 'items' => 'items', 'customers' => 'customers',
        'suppliers' => 'suppliers', 'cust_ledger' => 'customer_ledger', 'sup_ledger' => 'supplier_ledger',
        'sales' => 'sales', 'sale_lines' => 'sale_lines', 'returns' => 'sale_returns', 'return_lines' => 'return_lines',
        'purchases' => 'purchases', 'purchase_lines' => 'purchase_lines', 'stock_moves' => 'stock_moves',
        'held' => 'held_bills', 'shifts' => 'shifts', 'expenses' => 'expenses', 'audit' => 'audit_logs',
        'points' => 'loyalty_points',
    ];

    public function handle(): int
    {
        $path = (string) $this->argument('path');
        if (! is_file($path)) {
            $this->error("File not found: {$path}");

            return self::FAILURE;
        }
        if (! extension_loaded('pdo_sqlite')) {
            $this->error('PHP needs the pdo_sqlite extension for this import (enable it in php.ini).');

            return self::FAILURE;
        }
        $dir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'pos-import-'.bin2hex(random_bytes(6));
        mkdir($dir, 0700);
        try {
            foreach (['', '-wal'] as $suffix) {
                if (is_file($path.$suffix) && ! copy($path.$suffix, $dir.DIRECTORY_SEPARATOR.'pos.db'.$suffix)) {
                    $this->error("Could not read {$path}{$suffix}");

                    return self::FAILURE;
                }
            }
            $this->src = new PDO('sqlite:'.$dir.DIRECTORY_SEPARATOR.'pos.db', null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ]);

            return $this->import();
        } finally {
            $this->src = null; // closes the copy, so it can be deleted
            foreach (glob($dir.DIRECTORY_SEPARATOR.'*') ?: [] as $file) {
                @unlink($file);
            }
            @rmdir($dir);
        }
    }

    private function import(): int
    {
        $have = $this->src->query("SELECT name FROM sqlite_master WHERE type='table'")->fetchAll(PDO::FETCH_COLUMN);
        if (! in_array('sales', $have, true) || ! in_array('items', $have, true)) {
            $this->error('This does not look like a Kirana POS version 1 database.');

            return self::FAILURE;
        }

        if ($this->option('fresh')) {
            if (! $this->option('force') && ! $this->confirm('This ERASES everything in the MySQL database '.config('database.connections.mysql.database').'. Continue?')) {
                return self::FAILURE;
            }
            Artisan::call('migrate:fresh', ['--force' => true]);
        } elseif (DB::table('users')->exists() || DB::table('sales')->exists() || DB::table('items')->exists()) {
            $this->error('The MySQL database already has data. Run again with --fresh to replace it.');

            return self::FAILURE;
        }

        $counts = [];
        DB::transaction(function () use (&$counts, $have) {
            DB::table('settings')->delete();
            foreach (self::TABLES as $from => $to) {
                if (! in_array($from, $have, true)) {
                    continue;
                }
                $counts[$to] = $this->copy($from, $to);
            }
            $this->counters();
        });

        $this->table(['Table', 'Rows'], array_map(fn ($k, $v) => [$k, $v], array_keys($counts), $counts));
        $this->info('Import finished. Log in with the same names and PINs as before.');

        return self::SUCCESS;
    }

    private function copy(string $from, string $to): int
    {
        $n = 0;
        $batch = [];
        $saleByInvoice = $to === 'loyalty_points'
            ? DB::table('sales')->pluck('id', 'invoice_no')->all() : [];
        $saleByNote = $to === 'loyalty_points'
            ? DB::table('sale_returns')->pluck('sale_id', 'note_no')->all() : [];
        $stmt = $this->src->query("SELECT * FROM {$from}".($from === 'settings' ? '' : ' ORDER BY rowid'));
        foreach ($stmt as $r) {
            $batch[] = $this->convert($to, $r, $saleByInvoice, $saleByNote);
            if (count($batch) === 500) {
                DB::table($to)->insert($batch);
                $n += count($batch);
                $batch = [];
            }
        }
        if ($batch) {
            DB::table($to)->insert($batch);
            $n += count($batch);
        }

        return $n;
    }

    private function convert(string $to, array $r, array $saleByInvoice, array $saleByNote): array
    {
        $blankToNull = fn ($v) => $v === '' ? null : $v;
        switch ($to) {
            case 'users':
                return ['id' => $r['id'], 'name' => $r['name'], 'role' => $r['role'], 'active' => (bool) $r['active'],
                    'pin_hash' => 'pbkdf2_sha256$200000$'.$r['salt'].'$'.$r['pin_hash'],
                    'created_at' => now(), 'updated_at' => now()];
            case 'items':
                $r['offer_from'] = $blankToNull($r['offer_from'] ?? '');
                $r['offer_to'] = $blankToNull($r['offer_to'] ?? '');
                $r['gst_rate'] = round((float) $r['gst_rate'], 2);

                return $r;
            case 'purchase_lines':
                $r['expiry'] = $blankToNull($r['expiry'] ?? '');

                return $r;
            case 'held_bills':
                $r['data'] = json_encode($this->heldCart(json_decode($r['data'], true) ?: []));

                return $r;
            case 'loyalty_points':
                [$saleId, $kind] = $this->pointSource($r, $saleByInvoice, $saleByNote);

                return $r + ['sale_id' => $saleId, 'kind' => $kind];
            default:
                return $r;
        }
    }

    /** v1 refs: "<invoice>" (earn/redeem), "<note> of <invoice>" (return), "<note> restore". */
    private function pointSource(array $r, array $saleByInvoice, array $saleByNote): array
    {
        $ref = (string) $r['ref'];
        if (preg_match('/^(\S+) of (\S+)$/', $ref, $m)) {
            return [$saleByInvoice[$m[2]] ?? null, 'return'];
        }
        if (preg_match('/^(\S+) restore$/', $ref, $m)) {
            return [$saleByNote[$m[1]] ?? null, 'restore'];
        }
        if (isset($saleByInvoice[$ref])) {
            return [$saleByInvoice[$ref], (int) $r['points'] < 0 ? 'redeem' : 'earn'];
        }

        return [null, ''];
    }

    /** v1 held carts store rupees and units; version 2 stores paise and thousandths. */
    private function heldCart(array $c): array
    {
        $lines = [];
        foreach ($c['lines'] ?? [] as $l) {
            $lines[] = [
                'item_id' => (int) ($l['item_id'] ?? 0), 'name' => (string) ($l['name'] ?? ''), 'unit' => (string) ($l['unit'] ?? 'pcs'),
                'mrp' => (int) ($l['mrp'] ?? 0),
                'price' => Pos::parseDecimal((string) ($l['price'] ?? 0), 100) ?? 0,
                'qty' => Pos::parseDecimal((string) ($l['qty'] ?? 0), 1000) ?? 0,
                'manual' => (bool) ($l['manual'] ?? false),
            ];
        }

        return [
            'lines' => $lines,
            'discount' => Pos::parseDecimal((string) ($c['discount'] ?? 0), 100) ?? 0,
            'customer_id' => ($c['customer_id'] ?? '') !== '' ? (int) $c['customer_id'] : null,
            'redeem' => (int) ($c['redeem'] ?? 0),
        ];
    }

    /** Continue invoice and credit note numbers after the imported ones. */
    private function counters(): void
    {
        foreach ([['', 'sales', 'invoice_no'], ['CN', 'sale_returns', 'note_no']] as [$series, $table, $col]) {
            $max = [];
            foreach (DB::table($table)->pluck($col) as $no) {
                if (preg_match('/^'.preg_quote($series, '/').'(\d{4})\/(\d+)$/', $no, $m)) {
                    $max[$m[1]] = max($max[$m[1]] ?? 0, (int) $m[2]);
                }
            }
            foreach ($max as $fy => $last) {
                DB::table('doc_counters')->upsert([['series' => $series, 'fy' => (string) $fy, 'last_no' => $last]],
                    ['series', 'fy'], ['last_no']);
            }
        }
    }
}
