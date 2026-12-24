<?php

namespace App\Services;

use App\Support\Pos;
use App\Support\PosError;
use Illuminate\Support\Facades\DB;

/** Small helpers every service uses: settings, ledgers, stock moves, audit, document numbers. */
final class Core
{
    public const DEFAULT_SETTINGS = [
        'shop_name' => 'My Kirana Store', 'address' => '', 'phone' => '', 'gstin' => '', 'state' => '',
        'scheme' => 'regular', // regular | composition | unregistered
        'upi_id' => '', 'paper' => '80', 'loyalty_per100' => '0', 'point_value' => '1',
        'footer' => 'Thank you! Visit again.', 'block_negative_stock' => '0',
    ];

    /** @return array<string,string> */
    public static function settings(): array
    {
        $rows = DB::table('settings')->pluck('value', 'key')->all();

        return array_merge(self::DEFAULT_SETTINGS, $rows);
    }

    /** Settings as the plan allows: without the loyalty feature no points are given or taken. @return array<string,string> */
    public static function shopSettings(): array
    {
        $st = self::settings();
        if (! SubscriptionService::has('loyalty')) {
            $st['loyalty_per100'] = '0';
        }

        return $st;
    }

    /** Insert missing default settings. */
    public static function ensureSettings(): void
    {
        foreach (self::DEFAULT_SETTINGS as $k => $v) {
            DB::table('settings')->insertOrIgnore(['key' => $k, 'value' => $v]);
        }
    }

    public static function one(?object $row, string $missing = 'Record not found'): object
    {
        return $row ?? throw PosError::notFound($missing);
    }

    public static function move(int $itemId, int $qty, string $reason, string $ref, int $userId): void
    {
        DB::table('items')->where('id', $itemId)->update(['stock' => DB::raw('stock + '.(int) $qty)]);
        DB::table('stock_moves')->insert([
            'item_id' => $itemId, 'ts' => Pos::now(), 'qty' => $qty,
            'reason' => mb_substr($reason, 0, 220), 'ref' => mb_substr($ref, 0, 60), 'user_id' => $userId,
        ]);
    }

    public static function customerLedger(int $customerId, string $kind, int $amount, string $mode, string $note, int $userId): void
    {
        DB::table('customer_ledger')->insert([
            'customer_id' => $customerId, 'ts' => Pos::now(), 'kind' => $kind, 'amount' => $amount,
            'mode' => $mode, 'note' => mb_substr($note, 0, 200), 'user_id' => $userId,
        ]);
    }

    public static function supplierLedger(int $supplierId, string $kind, int $amount, string $mode, string $note, int $userId): void
    {
        DB::table('supplier_ledger')->insert([
            'supplier_id' => $supplierId, 'ts' => Pos::now(), 'kind' => $kind, 'amount' => $amount,
            'mode' => $mode, 'note' => mb_substr($note, 0, 200), 'user_id' => $userId,
        ]);
    }

    public static function customerBalance(int $customerId): int
    {
        return (int) DB::table('customer_ledger')->where('customer_id', $customerId)->sum('amount');
    }

    public static function supplierBalance(int $supplierId): int
    {
        return (int) DB::table('supplier_ledger')->where('supplier_id', $supplierId)->sum('amount');
    }

    public static function pointBalance(int $customerId): int
    {
        return (int) DB::table('loyalty_points')->where('customer_id', $customerId)->sum('points');
    }

    public static function addPoints(int $customerId, int $points, string $ref, ?int $saleId, string $kind): void
    {
        if ($points) {
            DB::table('loyalty_points')->insert([
                'customer_id' => $customerId, 'ts' => Pos::now(), 'points' => $points,
                'ref' => mb_substr($ref, 0, 60), 'sale_id' => $saleId, 'kind' => $kind,
            ]);
        }
    }

    public static function audit(int $userId, string $action, string $detail): void
    {
        DB::table('audit_logs')->insert([
            'ts' => Pos::now(), 'user_id' => $userId, 'action' => $action, 'detail' => mb_substr($detail, 0, 300),
        ]);
    }

    /**
     * Next consecutive number in the financial year, e.g. "2627/000042" or "CN2627/000003".
     *
     * Call only inside a transaction. The counter row stays locked until commit, so counters
     * running at the same time get consecutive numbers, and a rolled-back bill gives its number back.
     */
    public static function nextNumber(string $series, string $table, string $column): string
    {
        $fy = Pos::fyCode();
        $head = $series.$fy.'/';
        $row = DB::table('doc_counters')->where(['series' => $series, 'fy' => $fy])->lockForUpdate()->first();
        if (! $row) {
            // first document of the year: start after anything already numbered (e.g. imported from version 1)
            $max = (int) DB::table($table)->where($column, 'like', $head.'%')
                ->max(DB::raw('CAST(SUBSTRING('.$column.', '.(strlen($head) + 1).') AS UNSIGNED)'));
            DB::statement('INSERT INTO doc_counters (series, fy, last_no) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE last_no = last_no',
                [$series, $fy, $max]);
            $row = DB::table('doc_counters')->where(['series' => $series, 'fy' => $fy])->lockForUpdate()->first();
        }
        $next = (int) $row->last_no + 1;
        DB::table('doc_counters')->where(['series' => $series, 'fy' => $fy])->update(['last_no' => $next]);

        return sprintf('%s%06d', $head, $next);
    }

    /** Lock items in id order (the same order everywhere, so two counters cannot deadlock). */
    public static function lockItems(array $ids): array
    {
        $ids = array_values(array_unique(array_map('intval', $ids)));
        sort($ids);
        if (! $ids) {
            return [];
        }

        return DB::table('items')->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id')->all();
    }

    public static function lockCustomer(int $id, string $missing = 'Customer not found'): object
    {
        return self::one(DB::table('customers')->where('id', $id)->lockForUpdate()->first(), $missing);
    }
}
