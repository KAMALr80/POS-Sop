<?php

namespace App\Services;

use App\Support\Input;
use App\Support\Pos;
use Illuminate\Support\Facades\DB;

/** Reports, analytics, day book, dashboard, reorder and expiry. Ported from logic.py, features.py and more.py. */
final class ReportService
{
    /** Every sale line, and every returned line as a negative, between two times (shop-local). */
    private const NET = <<<'SQL'
        WITH x AS (
          SELECT l.item_id, l.name, l.hsn, l.unit, l.gst_rate, s.ts, l.qty, l.amount, l.taxable, l.cgst, l.sgst, l.cost
          FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.ts BETWEEN ? AND ?
          UNION ALL
          SELECT l.item_id, l.name, l.hsn, l.unit, l.gst_rate, t.ts, -rl.qty, -rl.amount, -rl.taxable, -rl.cgst, -rl.sgst, -rl.cost
          FROM return_lines rl JOIN sale_returns t ON t.id = rl.return_id JOIN sale_lines l ON l.id = rl.sale_line_id
          WHERE t.ts BETWEEN ? AND ?
        )
        SQL;

    private static function span(string $from, string $to): array
    {
        return [$from.' 00:00:00', $to.' 23:59:59'];
    }

    /** Run a query and cast the named columns to int. */
    private static function rows(string $sql, array $bind, array $ints = []): array
    {
        return array_map(function ($r) use ($ints) {
            $r = (array) $r;
            foreach ($ints as $k) {
                if (isset($r[$k])) {
                    $r[$k] = (int) $r[$k];
                }
            }
            if (isset($r['gst_rate'])) {
                $r['gst_rate'] = (float) $r['gst_rate'];
            }

            return $r;
        }, DB::select($sql, $bind));
    }

    private static function value(string $sql, array $bind = []): int
    {
        return (int) (DB::selectOne($sql, $bind)->v ?? 0);
    }

    public static function receivable(): int
    {
        return self::value('SELECT COALESCE(SUM(b),0) v FROM (SELECT SUM(amount) b FROM customer_ledger GROUP BY customer_id) t WHERE b > 0');
    }

    public static function payable(): int
    {
        return self::value('SELECT COALESCE(SUM(b),0) v FROM (SELECT SUM(amount) b FROM supplier_ledger GROUP BY supplier_id) t WHERE b > 0');
    }

    public static function report(array $q): array
    {
        [$from, $to] = Input::of($q)->range();
        $r = self::span($from, $to);
        $r2 = [...$r, ...$r];
        $money = ['bills', 'total', 'discount', 'cash', 'upi', 'card', 'credit', 'taxable', 'cgst', 'sgst', 'amount', 'qty', 'profit'];
        $s = self::rows('SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(discount),0) discount,
            COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi, COALESCE(SUM(card),0) card, COALESCE(SUM(credit),0) credit,
            COALESCE(SUM(taxable),0) taxable, COALESCE(SUM(cgst),0) cgst, COALESCE(SUM(sgst),0) sgst
            FROM sales WHERE ts BETWEEN ? AND ?', $r, $money)[0];
        $ret = self::rows('SELECT COALESCE(SUM(total),0) total, COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi,
            COALESCE(SUM(credit),0) credit, COALESCE(SUM(taxable),0) taxable, COALESCE(SUM(cgst),0) cgst,
            COALESCE(SUM(sgst),0) sgst FROM sale_returns WHERE ts BETWEEN ? AND ?', $r, $money)[0];
        $collected = [];
        foreach (DB::select("SELECT mode, SUM(amount) a FROM customer_ledger WHERE kind='payment' AND ts BETWEEN ? AND ? GROUP BY mode", $r) as $x) {
            $collected[$x->mode] = -(int) $x->a;
        }
        $paidOut = [];
        foreach (DB::select("SELECT mode, SUM(amount) a FROM supplier_ledger WHERE kind='payment' AND ts BETWEEN ? AND ? GROUP BY mode", $r) as $x) {
            $paidOut[$x->mode] = -(int) $x->a;
        }
        $profit = self::value(self::NET.'SELECT COALESCE(SUM(taxable - cost),0) v FROM x', $r2);
        $expenses = self::rows('SELECT category, mode, SUM(amount) amount FROM expenses WHERE deleted = 0 AND ts BETWEEN ? AND ?
            GROUP BY category, mode', $r, ['amount']);
        $spent = array_sum(array_column($expenses, 'amount'));
        $cashSpent = array_sum(array_map(fn ($x) => $x['mode'] === 'cash' ? $x['amount'] : 0, $expenses));
        $cols = 'SUM(taxable) taxable, SUM(cgst) cgst, SUM(sgst) sgst, SUM(amount) amount';

        return [
            'from' => $from, 'to' => $to, 'sales' => $s, 'returns' => $ret,
            'collected' => (object) $collected, 'paid_out' => (object) $paidOut, 'profit' => $profit,
            'expenses' => $spent, 'expense_breakdown' => $expenses, 'net_profit' => $profit - $spent,
            'cash_in_hand' => $s['cash'] - $ret['cash'] + ($collected['cash'] ?? 0) - ($paidOut['cash'] ?? 0) - $cashSpent,
            'gst' => self::rows(self::NET."SELECT gst_rate, {$cols} FROM x GROUP BY gst_rate ORDER BY gst_rate", $r2, $money),
            'hsn' => self::rows(self::NET."SELECT hsn, unit, gst_rate, SUM(qty) qty, {$cols} FROM x GROUP BY hsn, unit, gst_rate ORDER BY hsn", $r2, $money),
            'top' => self::rows(self::NET.'SELECT MAX(name) name, MAX(unit) unit, SUM(qty) qty, SUM(amount) amount, SUM(taxable - cost) profit
                FROM x GROUP BY item_id ORDER BY amount DESC LIMIT 20', $r2, $money),
            'cashiers' => self::rows('SELECT u.name, s.counter, COUNT(*) bills, SUM(s.total) total, SUM(s.cash) cash
                FROM sales s JOIN users u ON u.id = s.user_id WHERE s.ts BETWEEN ? AND ? GROUP BY u.id, u.name, s.counter
                ORDER BY total DESC', $r, $money),
            'purchases' => self::value('SELECT COALESCE(SUM(total),0) v FROM purchases WHERE cancelled = 0 AND ts BETWEEN ? AND ?', $r),
            'stock_value' => self::value('SELECT COALESCE(SUM(GREATEST(stock,0) * cost DIV 1000),0) v FROM items WHERE active = 1'),
            'receivable' => self::receivable(),
            'payable' => self::payable(),
        ];
    }

    public static function analytics(array $q): array
    {
        [$from, $to] = Input::of($q)->range();
        $r = self::span($from, $to);
        $r2 = [...$r, ...$r];
        $ints = ['amount', 'profit', 'bills', 'hour', 'qty', 'stock', 'value'];
        // The label is worked out in a derived table and grouped by name: MariaDB does not match an
        // expression in GROUP BY against the same expression in SELECT under ONLY_FULL_GROUP_BY.
        $group = fn (string $col) => self::rows(self::NET."SELECT g.label name, SUM(g.amount) amount, SUM(g.profit) profit
            FROM (SELECT COALESCE(NULLIF(i.{$col},''),'(none)') label, x.amount, x.taxable - x.cost profit
            FROM x JOIN items i ON i.id = x.item_id) g GROUP BY g.label ORDER BY amount DESC", $r2, $ints);
        $since = Pos::today()->subDays(60)->toDateString().' 00:00:00';
        $all = ['1000-01-01 00:00:00', '9999-12-31 23:59:59'];

        return [
            'categories' => $group('category'),
            'brands' => $group('brand'),
            'hours' => self::rows('SELECT HOUR(ts) hour, COUNT(*) bills, SUM(total) amount FROM sales
                WHERE ts BETWEEN ? AND ? GROUP BY HOUR(ts) ORDER BY hour', $r, $ints),
            'months' => self::rows(self::NET."SELECT DATE_FORMAT(ts, '%Y-%m') month, SUM(amount) amount, SUM(taxable - cost) profit
                FROM x GROUP BY DATE_FORMAT(ts, '%Y-%m') ORDER BY month DESC LIMIT 12", [...$all, ...$all], $ints),
            'customers' => self::rows('SELECT c.id, c.name, c.phone, COUNT(*) bills, SUM(s.total) amount FROM sales s
                JOIN customers c ON c.id = s.customer_id WHERE s.ts BETWEEN ? AND ?
                GROUP BY c.id, c.name, c.phone ORDER BY amount DESC LIMIT 20', $r, $ints),
            'dead' => self::rows('SELECT id, name, unit, stock, stock * cost DIV 1000 value FROM items WHERE active = 1 AND stock > 0
                AND id NOT IN (SELECT l.item_id FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE s.ts >= ?)
                ORDER BY value DESC LIMIT 100', [$since], $ints),
        ];
    }

    /** Every payment in (+) and out (-), with its mode and reference. */
    public static function daybook(array $q): array
    {
        [$from, $to] = Input::of($q)->range();
        $r = self::span($from, $to);
        $out = [];
        $add = function (string $sql, string $kind, ?string $mode, int $sign) use (&$out, $r) {
            foreach (DB::select($sql, $r) as $x) {
                if ((int) $x->amount) {
                    $out[] = ['ts' => $x->ts, 'kind' => $kind, 'mode' => $mode ?? $x->mode, 'ref' => (string) $x->ref,
                        'amount' => $sign * (int) $x->amount];
                }
            }
        };
        $w = ' WHERE ts BETWEEN ? AND ?';
        foreach (['cash', 'upi', 'card'] as $mode) {
            $ref = $mode === 'cash' ? 'invoice_no' : "CONCAT(invoice_no, IF(pay_ref = '', '', CONCAT(' · ', pay_ref)))";
            $add("SELECT ts, {$ref} ref, {$mode} amount FROM sales".$w, 'Sale', $mode, 1);
        }
        foreach (['cash', 'upi'] as $mode) {
            $add("SELECT ts, note_no ref, {$mode} amount FROM sale_returns".$w, 'Refund', $mode, -1);
        }
        $add('SELECT ts, note ref, mode, -amount amount FROM customer_ledger'.$w." AND kind = 'payment'", 'Credit received', null, 1);
        $add('SELECT ts, note ref, mode, -amount amount FROM supplier_ledger'.$w." AND kind = 'payment'", 'Supplier payment', null, -1);
        $add("SELECT ts, CONCAT(category, ' ', note) ref, mode, amount FROM expenses".$w.' AND deleted = 0', 'Expense', null, -1);
        $totals = [];
        foreach ($out as $x) {
            $totals[$x['mode']] = ($totals[$x['mode']] ?? 0) + $x['amount'];
        }
        usort($out, fn ($a, $b) => strcmp($b['ts'], $a['ts']));

        return ['entries' => $out, 'totals' => (object) $totals];
    }

    /** item_id => net quantity sold (milli) since a date. */
    private static function soldSince(string $since): array
    {
        $out = [];
        foreach (DB::select('SELECT l.item_id, SUM(l.qty) q FROM sale_lines l JOIN sales s ON s.id = l.sale_id
            WHERE s.ts >= ? GROUP BY l.item_id', [$since.' 00:00:00']) as $x) {
            $out[$x->item_id] = (int) $x->q;
        }
        foreach (DB::select('SELECT l.item_id, SUM(rl.qty) q FROM return_lines rl JOIN sale_returns t ON t.id = rl.return_id
            JOIN sale_lines l ON l.id = rl.sale_line_id WHERE t.ts >= ? GROUP BY l.item_id', [$since.' 00:00:00']) as $x) {
            $out[$x->item_id] = ($out[$x->item_id] ?? 0) - (int) $x->q;
        }

        return $out;
    }

    /** From the last 30 days of sales: what runs out when, and how much to order (15 days). */
    public static function reorder(): array
    {
        $today = Pos::today();
        $sold = self::soldSince($today->subDays(29)->toDateString());
        $first = DB::selectOne('SELECT MIN(DATE(ts)) d FROM sales')->d;
        $days = $first ? min(30, max(7, (int) Input::day($first)->diffInDays($today) + 1)) : 30;
        $out = [];
        foreach (DB::table('items')->where('active', true)->orderBy('name')->get() as $it) {
            $stock = (int) $it->stock;
            $min = (int) $it->min_stock;
            $perDay = max($sold[$it->id] ?? 0, 0) / $days;
            $daysLeft = $perDay ? max($stock, 0) / $perDay : null;
            $low = $min > 0 && $stock <= $min;
            if (! ($low || $stock < 0 || ($daysLeft !== null && $daysLeft < 7))) {
                continue;
            }
            $want = Pos::roundEven(max($perDay * 15, $min * 2) - $stock);
            $step = in_array($it->unit, Pos::LOOSE_UNITS, true) ? 100 : 1000;
            $q = intdiv($want, $step) + ($want % $step > 0 ? 1 : 0);
            $order = max(0, $q * $step);
            $out[] = ['id' => (int) $it->id, 'name' => $it->name, 'unit' => $it->unit, 'stock' => $stock, 'min_stock' => $min,
                'per_day' => Pos::roundEven($perDay), 'days_left' => $daysLeft === null ? null : (int) $daysLeft,
                'order' => $order, 'cost' => Pos::halfUp($order * (int) $it->cost, 1000)];
        }
        usort($out, fn ($a, $b) => [$a['days_left'] === null, $a['days_left'] ?? 0] <=> [$b['days_left'] === null, $b['days_left'] ?? 0]);

        return $out;
    }

    public static function expiring(): array
    {
        $limit = Pos::today()->addDays(30)->toDateString();

        return self::rows('SELECT l.id, i.id item_id, i.name, i.unit, i.stock, l.qty, l.expiry, s.name supplier FROM purchase_lines l
            JOIN items i ON i.id = l.item_id JOIN purchases p ON p.id = l.purchase_id JOIN suppliers s ON s.id = p.supplier_id
            WHERE l.expiry IS NOT NULL AND l.expiry <= ? AND l.cleared = 0 AND p.cancelled = 0 AND i.stock > 0 AND i.active = 1
            ORDER BY l.expiry, l.id', [$limit], ['id', 'item_id', 'stock', 'qty']);
    }

    public static function expiryClear(int $id): array
    {
        DB::table('purchase_lines')->where('id', $id)->update(['cleared' => true]);

        return ['ok' => true];
    }

    /**
     * Owner's dashboard: everything from version 1 plus the breakdowns behind the charts.
     * $days (7, 14 or 30) sets the trend and the period for category, hours, payment mix and top items.
     */
    public static function dashboard(array $q): array
    {
        $days = in_array((int) ($q['days'] ?? 14), [7, 14, 30], true) ? (int) ($q['days'] ?? 14) : 14;
        $today = Pos::today();
        $start = $today->subDays($days - 1);
        $byDay = [];
        for ($n = 0; $n < $days; $n++) {
            $byDay[$start->addDays($n)->toDateString()] = ['total' => 0, 'bills' => 0, 'profit' => 0];
        }
        foreach ([['sales', 1], ['sale_returns', -1]] as [$table, $sign]) {
            foreach (DB::select("SELECT DATE(ts) d, SUM(total) t, COUNT(*) n FROM {$table} WHERE ts >= ? GROUP BY DATE(ts)",
                [$start->toDateString().' 00:00:00']) as $x) {
                if (isset($byDay[$x->d])) {
                    $byDay[$x->d]['total'] += $sign * (int) $x->t;
                    if ($sign > 0) {
                        $byDay[$x->d]['bills'] = (int) $x->n;
                    }
                }
            }
        }
        $span = [$start->toDateString().' 00:00:00', $today->toDateString().' 23:59:59'];
        foreach (DB::select(self::NET.'SELECT DATE(ts) d, SUM(taxable - cost) p FROM x GROUP BY DATE(ts)', [...$span, ...$span]) as $x) {
            if (isset($byDay[$x->d])) {
                $byDay[$x->d]['profit'] = (int) $x->p;
            }
        }
        $todayKey = $today->toDateString();
        $yesterday = $today->subDay()->toDateString();
        $pay = self::rows('SELECT COUNT(*) bills, COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi,
            COALESCE(SUM(card),0) card, COALESCE(SUM(credit),0) credit FROM sales WHERE ts BETWEEN ? AND ?',
            self::span($todayKey, $todayKey), ['bills', 'cash', 'upi', 'card', 'credit'])[0];
        $mix = self::rows('SELECT COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi, COALESCE(SUM(card),0) card,
            COALESCE(SUM(credit),0) credit FROM sales WHERE ts BETWEEN ? AND ?', $span, ['cash', 'upi', 'card', 'credit'])[0];
        $analytics = self::analytics(['from' => $start->toDateString(), 'to' => $todayKey]);
        $top = self::rows(self::NET.'SELECT item_id, MAX(name) name, MAX(unit) unit, SUM(qty) qty, SUM(amount) amount,
            SUM(taxable - cost) profit FROM x GROUP BY item_id ORDER BY amount DESC LIMIT 8', [...$span, ...$span],
            ['item_id', 'qty', 'amount', 'profit']);
        $reorder = self::reorder();
        $expiring = self::expiring();
        $periodBills = array_sum(array_column($byDay, 'bills'));
        $periodTotal = array_sum(array_column($byDay, 'total'));

        return [
            'days_count' => $days,
            'today' => $byDay[$todayKey]['total'],
            'yesterday' => $byDay[$yesterday]['total'] ?? 0,
            'today_profit' => $byDay[$todayKey]['profit'],
            'days' => array_map(fn ($d, $v) => ['date' => $d, ...$v], array_keys($byDay), $byDay),
            'period_total' => $periodTotal,
            'period_bills' => $periodBills,
            'average_bill' => $periodBills ? intdiv($periodTotal, $periodBills) : 0,
            'payments' => $pay,
            'payment_mix' => $mix,
            'categories' => array_slice($analytics['categories'], 0, 8),
            'hours' => $analytics['hours'],
            'top_items' => $top,
            'reorder' => count($reorder),
            'low_stock' => array_slice($reorder, 0, 8),
            'expiring' => count($expiring),
            'expiring_list' => array_slice($expiring, 0, 8),
            'receivable' => self::receivable(),
            'open_shifts' => self::rows('SELECT u.name, s.opened FROM shifts s JOIN users u ON u.id = s.user_id
                WHERE s.closed IS NULL ORDER BY s.opened', []),
        ];
    }

    public static function audit(): array
    {
        return self::rows('SELECT a.id, a.ts, a.action, a.detail, u.name user FROM audit_logs a JOIN users u ON u.id = a.user_id
            ORDER BY a.id DESC LIMIT 300', []);
    }
}
