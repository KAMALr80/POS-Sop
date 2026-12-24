<?php

namespace App\Services;

use App\Models\User;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/** Billing, bills, returns with credit notes, held bills. Ported from logic.py. */
final class SaleService
{
    /** Largest bill: ₹10 crore. Keeps the discount arithmetic inside 64-bit integers. */
    private const MAX_BILL = 10_000_000_000;

    /**
     * Create a bill. Safe to retry with the same request_id (returns the same bill), and safe
     * with several counters at once (item, customer and counter rows are locked in a fixed order).
     */
    public static function create(User $user, array $data): array
    {
        $d = Input::of($data);
        $rid = $d->text('request_id', 'request_id', true, 64);
        $norm = self::normalise($d);
        $digest = hash('sha256', json_encode($norm));

        $existing = self::byRequest($rid, $digest, $user);
        if ($existing) {
            return $existing;
        }
        try {
            $id = DB::transaction(fn () => self::insert($user, $d, $rid, $digest, $norm), 5);
        } catch (UniqueConstraintViolationException $e) {
            // the same cart arrived twice at the same moment (network retry): the other copy won
            $existing = self::byRequest($rid, $digest, $user);
            if ($existing) {
                return $existing;
            }
            throw $e;
        }

        return self::get($user, $id);
    }

    private static function byRequest(string $rid, string $digest, User $user): ?array
    {
        $old = DB::table('sales')->where('request_id', $rid)->first(['id', 'invoice_no', 'req_hash']);
        if (! $old) {
            return null;
        }
        if (! hash_equals($old->req_hash, $digest)) {
            throw new PosError("Bill {$old->invoice_no} was already created for this cart. Check 'Bills', ".
                'then press Clear and bill only the remaining goods.', 409);
        }

        return self::get($user, (int) $old->id);
    }

    /** The parts of the request that define the bill, as checked integers. */
    private static function normalise(Input $d): array
    {
        $lines = [];
        foreach ($d->list('lines') as $w) {
            if (! is_array($w)) {
                throw new PosError('Invalid data');
            }
            $lines[] = [
                'item_id' => Input::of($w)->id('item_id'),
                'qty' => $w['qty'] ?? null,
                'price' => $w['price'] ?? null,
            ];
        }

        return [
            'lines' => $lines,
            'discount' => $d->paise('discount', 'Discount'),
            'redeem_points' => Input::integer($d->raw('redeem_points', 0), 'Points to redeem', 0, 10_000_000),
            'customer_id' => $d->id('customer_id'),
            'cash' => $d->paise('cash', 'cash'), 'upi' => $d->paise('upi', 'upi'),
            'card' => $d->paise('card', 'card'), 'credit' => $d->paise('credit', 'credit'),
        ];
    }

    private static function insert(User $user, Input $d, string $rid, string $digest, array $n): int
    {
        $st = Core::shopSettings();
        SubscriptionService::needCounter($d->text('counter', limit: 20) ?: 'Counter 1');
        if ($n['credit']) {
            SubscriptionService::needFeature('credit');
        }
        if ($n['redeem_points']) {
            SubscriptionService::needFeature('loyalty');
        }
        if (! $n['lines']) {
            throw new PosError('The bill is empty');
        }
        if ($st['scheme'] === 'regular' && $st['gstin'] === '') {
            throw new PosError('Add the shop GSTIN in Settings first (or change the GST type)');
        }
        $items = Core::lockItems(array_column($n['lines'], 'item_id'));
        $lines = [];
        $used = [];
        foreach ($n['lines'] as $w) {
            $it = $items[$w['item_id']] ?? null;
            if (! $it || ! $it->active) {
                throw PosError::notFound('Item was removed; delete it from the bill');
            }
            $qty = Input::asMilli($w['qty'], $it->name.' qty', 1);
            $price = Input::asPaise($w['price'], 'Rate');
            if ((int) $it->mrp && $price > (int) $it->mrp) {
                throw new PosError("{$it->name}: rate cannot exceed MRP");
            }
            $used[$it->id] = ($used[$it->id] ?? 0) + $qty;
            if ($st['block_negative_stock'] === '1' && $used[$it->id] > (int) $it->stock) {
                throw new PosError("{$it->name}: only ".Pos::qty((int) $it->stock).' in stock');
            }
            $lines[] = ['it' => $it, 'qty' => $qty, 'price' => $price, 'gross' => Pos::halfUp($qty * $price, 1000)];
        }
        $subtotal = array_sum(array_column($lines, 'gross'));
        if ($subtotal > self::MAX_BILL) {
            throw new PosError('The bill is too large');
        }
        $discount = $n['discount'];
        $manualDiscount = $discount;
        $redeem = $n['redeem_points'];
        $cust = $n['customer_id'] ? Core::lockCustomer($n['customer_id']) : null;
        if ($redeem) {
            if (! $cust || $redeem > Core::pointBalance($cust->id)) {
                throw new PosError('The customer does not have that many points');
            }
            $discount += $redeem * self::pointValue($st);
        }
        if ($discount > $subtotal) {
            throw new PosError('Discount is more than the bill');
        }
        // spread the discount over lines in proportion so GST stays correct
        $leftDisc = $discount;
        $leftGross = $subtotal;
        foreach ($lines as &$x) {
            $share = $leftGross ? Pos::halfUp($leftDisc * $x['gross'], $leftGross) : 0;
            $leftDisc -= $share;
            $leftGross -= $x['gross'];
            $x['amount'] = $x['gross'] - $share;
            $x['rate'] = $st['scheme'] === 'regular' ? Pos::rateBp($x['it']->gst_rate) : 0;
            [$x['taxable'], $x['cgst'], $x['sgst']] = Pos::splitTax($x['amount'], $x['rate']);
        }
        unset($x);
        $net = $subtotal - $discount;
        $total = Pos::halfUp($net, 100) * 100;
        ['cash' => $cash, 'upi' => $upi, 'card' => $card, 'credit' => $credit] = $n;
        if ($cash + $upi + $card + $credit !== $total) {
            throw new PosError('Payments do not add up to the bill total '.Pos::rupees($total).'. Check the bill again.');
        }
        if ($credit) {
            if (! $cust) {
                throw new PosError('Select a customer for credit');
            }
            $limit = (int) $cust->credit_limit;
            if ($limit && Core::customerBalance($cust->id) + $credit > $limit) {
                throw new PosError("This would exceed {$cust->name}'s credit limit of ".Pos::rupees($limit, 0));
            }
        }
        $inv = Core::nextNumber('', 'sales', 'invoice_no');
        $now = Pos::now();
        $earned = $cust ? self::pointsEarned($total, $st['loyalty_per100']) : 0;
        $sid = DB::table('sales')->insertGetId([
            'invoice_no' => $inv, 'request_id' => $rid, 'req_hash' => $digest, 'ts' => $now, 'user_id' => $user->id,
            'counter' => $d->text('counter', limit: 20) ?: 'Counter 1', 'scheme' => $st['scheme'],
            'customer_id' => $cust?->id, 'cust_name' => $cust->name ?? '', 'cust_gstin' => $cust->gstin ?? '',
            'subtotal' => $subtotal, 'discount' => $discount, 'roundoff' => $total - $net, 'total' => $total,
            'taxable' => array_sum(array_column($lines, 'taxable')), 'cgst' => array_sum(array_column($lines, 'cgst')),
            'sgst' => array_sum(array_column($lines, 'sgst')),
            'cash' => $cash, 'upi' => $upi, 'card' => $card, 'credit' => $credit,
            'points_earned' => $earned, 'points_redeemed' => $redeem,
            'pay_ref' => ($upi || $card) ? $d->text('pay_ref', limit: 40) : '',
        ]);
        foreach ($lines as $x) {
            $it = $x['it'];
            $cost = Pos::halfUp($x['qty'] * (int) $it->cost, 1000);
            if ($st['scheme'] === 'regular') { // input credit applies, so cost excludes GST
                $cost = Pos::splitTax($cost, Pos::rateBp($it->gst_rate))[0];
            }
            DB::table('sale_lines')->insert([
                'sale_id' => $sid, 'item_id' => $it->id, 'name' => $it->name, 'hsn' => $it->hsn, 'unit' => $it->unit,
                'qty' => $x['qty'], 'price' => $x['price'], 'mrp' => (int) $it->mrp, 'amount' => $x['amount'],
                'gst_rate' => $x['rate'] / 100, 'taxable' => $x['taxable'], 'cgst' => $x['cgst'], 'sgst' => $x['sgst'],
                'cost' => $cost,
            ]);
            Core::move($it->id, -$x['qty'], 'sale', $inv, $user->id);
            $allowed = Pos::bestPrice($it, $used[$it->id]);
            if ($x['price'] < $allowed) {
                Core::audit($user->id, 'sold below price',
                    "{$inv} {$it->name}: ".Pos::rupees($allowed).' sold at '.Pos::rupees($x['price']));
            }
        }
        if ($manualDiscount) {
            Core::audit($user->id, 'discount', "{$inv}: ".Pos::rupees($manualDiscount));
        }
        if ($cust) {
            Core::addPoints($cust->id, -$redeem, $inv, $sid, 'redeem');
            Core::addPoints($cust->id, $earned, $inv, $sid, 'earn');
        }
        if ($credit) {
            Core::customerLedger($cust->id, 'bill', $credit, '', $inv, $user->id);
        }

        return $sid;
    }

    /** Value of one loyalty point in paise. */
    public static function pointValue(array $st): int
    {
        return max(0, Pos::parseDecimal($st['point_value'] ?? '0', 100) ?? 0);
    }

    /** Points for a bill: whole ₹100s × points per ₹100, rounded down (exact decimal arithmetic). */
    public static function pointsEarned(int $total, string $per100): int
    {
        $milli = max(0, Pos::parseDecimal($per100 ?: '0', 1000) ?? 0);

        return intdiv(intdiv($total, 10000) * $milli, 1000);
    }

    public static function get(User $user, int $id): array
    {
        $s = DB::table('sales as s')->join('users as u', 'u.id', '=', 's.user_id')
            ->where('s.id', $id)->first(['s.*', 'u.name as cashier']);
        $s = (array) Core::one($s, 'Bill not found');
        unset($s['request_id'], $s['req_hash']);
        $s['lines'] = DB::table('sale_lines as l')->where('l.sale_id', $id)->orderBy('l.id')
            ->get(['l.id', 'l.item_id', 'l.name', 'l.hsn', 'l.unit', 'l.qty', 'l.price', 'l.mrp', 'l.amount', 'l.gst_rate',
                'l.taxable', 'l.cgst', 'l.sgst',
                DB::raw('(SELECT COALESCE(SUM(r.qty),0) FROM return_lines r WHERE r.sale_line_id = l.id) AS returned')])
            ->map(function ($l) {
                $l = (array) $l;
                $l['gst_rate'] = (float) $l['gst_rate'];
                $l['returned'] = (int) $l['returned'];

                return $l;
            })->all();
        $s['returns'] = DB::table('sale_returns')->where('sale_id', $id)->orderBy('id')
            ->get(['id', 'note_no', 'ts', 'total', 'reason'])->map(fn ($r) => (array) $r)->all();
        $s['shop'] = Core::settings();
        $s['customer_points'] = $s['customer_id'] ? Core::pointBalance((int) $s['customer_id']) : 0;
        $s['customer_balance'] = $s['customer_id'] ? Core::customerBalance((int) $s['customer_id']) : 0;

        return $s;
    }

    public static function idByInvoice(string $invoice): int
    {
        return (int) Core::one(DB::table('sales')->where('invoice_no', $invoice)->first(['id']), 'Bill not found')->id;
    }

    public static function list(array $q): array
    {
        $in = Input::of($q);
        [$from, $to] = $in->range();
        $query = DB::table('sales as s')->join('users as u', 'u.id', '=', 's.user_id')
            ->select(['s.id', 's.invoice_no', 's.ts', 's.total', 's.cust_name', 's.customer_id', 's.counter', 'u.name as cashier',
                's.cash', 's.upi', 's.card', 's.credit',
                DB::raw('(SELECT COALESCE(SUM(r.total),0) FROM sale_returns r WHERE r.sale_id = s.id) AS returned')])
            ->orderByDesc('s.id');
        $search = $in->text('q');
        if ($search !== '') {
            $like = '%'.addcslashes($search, '%_\\').'%';
            $query->where(fn ($w) => $w->where('s.invoice_no', 'like', $like)->orWhere('s.cust_name', 'like', $like))->limit(200);
        } else {
            $query->whereBetween('s.ts', [$from.' 00:00:00', $to.' 23:59:59'])->limit(500);
        }

        return $query->get()->map(function ($r) {
            $r = (array) $r;
            $r['returned'] = (int) $r['returned'];

            return $r;
        })->all();
    }

    /** Return part or all of a bill. Reduces the customer's credit first, refunds the rest. */
    public static function return(User $user, int $saleId, array $data): array
    {
        $d = Input::of($data);
        $s = Core::one(DB::table('sales')->where('id', $saleId)->lockForUpdate()->first(), 'Bill not found');
        $reason = $d->text('reason', 'Reason', true);
        $lines = DB::table('sale_lines')->where('sale_id', $s->id)->orderBy('id')->get();
        $asked = [];
        foreach ($d->list('qty') as $k => $v) {
            $asked[(int) $k] = Input::asMilli($v, 'Return qty');
        }
        Core::lockItems($lines->pluck('item_id')->all());
        $cust = $s->customer_id ? Core::lockCustomer((int) $s->customer_id) : null;
        $out = [];
        $complete = true;
        foreach ($lines as $ln) {
            $done = DB::table('return_lines')->where('sale_line_id', $ln->id)->selectRaw(
                'COALESCE(SUM(qty),0) q, COALESCE(SUM(amount),0) a, COALESCE(SUM(taxable),0) t, COALESCE(SUM(cgst),0) g, COALESCE(SUM(cost),0) k'
            )->first();
            $left = (int) $ln->qty - (int) $done->q;
            $q = $asked[$ln->id] ?? 0;
            if ($q > $left) {
                throw new PosError("{$ln->name}: only ".Pos::qty($left).' can be returned');
            }
            if ($q < $left) {
                $complete = false;
            }
            if (! $q) {
                continue;
            }
            if ($q === $left) { // last part takes the whole remainder so no paisa is lost
                $amt = (int) $ln->amount - (int) $done->a;
                $tax = (int) $ln->taxable - (int) $done->t;
                $half = (int) $ln->cgst - (int) $done->g;
                $cost = (int) $ln->cost - (int) $done->k;
            } else {
                $amt = Pos::halfUp((int) $ln->amount * $q, (int) $ln->qty);
                [, $half] = Pos::splitTax($amt, Pos::rateBp($ln->gst_rate));
                $tax = $amt - 2 * $half;
                $cost = Pos::halfUp((int) $ln->cost * $q, (int) $ln->qty);
            }
            $out[] = ['line' => $ln, 'qty' => $q, 'amount' => $amt, 'taxable' => $tax, 'half' => $half, 'cost' => $cost];
        }
        if (! $out) {
            throw new PosError('Enter the quantity being returned');
        }
        $already = (int) DB::table('sale_returns')->where('sale_id', $s->id)->sum('total');
        $total = $complete
            ? (int) $s->total - $already
            : min(Pos::halfUp(array_sum(array_column($out, 'amount')), 100) * 100, (int) $s->total - $already);
        $credit = $cust ? max(0, min($total, Core::customerBalance($cust->id))) : 0;
        $rest = $total - $credit;
        $mode = $d->raw('refund_mode') === 'upi' ? 'upi' : 'cash';
        [$cash, $upi] = $mode === 'upi' ? [0, $rest] : [$rest, 0];
        $note = Core::nextNumber('CN', 'sale_returns', 'note_no');
        $halves = array_sum(array_column($out, 'half'));
        $rid = DB::table('sale_returns')->insertGetId([
            'note_no' => $note, 'sale_id' => $s->id, 'ts' => Pos::now(), 'user_id' => $user->id, 'reason' => $reason,
            'total' => $total, 'taxable' => array_sum(array_column($out, 'taxable')), 'cgst' => $halves, 'sgst' => $halves,
            'cash' => $cash, 'upi' => $upi, 'credit' => $credit,
        ]);
        foreach ($out as $x) {
            DB::table('return_lines')->insert([
                'return_id' => $rid, 'sale_line_id' => $x['line']->id, 'qty' => $x['qty'], 'amount' => $x['amount'],
                'taxable' => $x['taxable'], 'cgst' => $x['half'], 'sgst' => $x['half'], 'cost' => $x['cost'],
            ]);
            Core::move((int) $x['line']->item_id, $x['qty'], 'return', $note, $user->id);
        }
        if ($credit) {
            Core::customerLedger($cust->id, 'return', -$credit, '', $note, $user->id);
        }
        if ($cust) {
            // take back earned points in proportion; give redeemed points back when the whole bill is returned
            $taken = -(int) DB::table('loyalty_points')->where(['sale_id' => $s->id, 'kind' => 'return'])->sum('points');
            $due = $complete ? (int) $s->points_earned
                : intdiv((int) $s->points_earned * ($already + $total), max((int) $s->total, 1));
            Core::addPoints($cust->id, -($due - $taken), "{$note} of {$s->invoice_no}", $s->id, 'return');
            if ($complete) {
                Core::addPoints($cust->id, (int) $s->points_redeemed, "{$note} restore", $s->id, 'restore');
            }
        }
        Core::audit($user->id, 'return', "{$note} (bill {$s->invoice_no}) ".Pos::rupees($total).": {$reason}");

        return ['note_no' => $note, 'total' => $total, 'cash' => $cash, 'upi' => $upi, 'credit' => $credit];
    }

    // ---------- held bills (can be resumed from any counter) ----------

    public static function heldList(): array
    {
        return DB::table('held_bills')->orderBy('id')->get(['id', 'ts', 'label'])->map(fn ($r) => (array) $r)->all();
    }

    public static function hold(array $data): array
    {
        $json = json_encode($data['data'] ?? (object) []);
        if ($json === false || strlen($json) > 100_000) {
            throw new PosError('Bill is too large');
        }
        $id = DB::table('held_bills')->insertGetId([
            'ts' => Pos::now(), 'label' => Input::cleanText($data['label'] ?? '') ?: 'Hold', 'data' => $json,
        ]);

        return ['id' => $id];
    }

    public static function take(int $id): array
    {
        $r = Core::one(DB::table('held_bills')->where('id', $id)->lockForUpdate()->first(), 'Another counter already opened this bill');
        DB::table('held_bills')->where('id', $id)->delete();

        return ['data' => json_decode($r->data, true)];
    }
}
