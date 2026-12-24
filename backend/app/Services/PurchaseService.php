<?php

namespace App\Services;

use App\Models\User;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Illuminate\Support\Facades\DB;

/** Goods received from suppliers. Ported from logic.py. */
final class PurchaseService
{
    public static function create(User $user, array $data): array
    {
        $d = Input::of($data);
        $sup = Core::one(DB::table('suppliers')->where('id', $d->id('supplier_id'))->lockForUpdate()->first(), 'Select a supplier');
        $wanted = $d->list('lines');
        if (! $wanted) {
            throw new PosError('Add at least one item');
        }
        $billNo = $d->text('bill_no', limit: 40);
        if ($billNo !== '' && DB::table('purchases')->where(['supplier_id' => $sup->id, 'bill_no' => $billNo, 'cancelled' => false])->exists()) {
            throw new PosError("Supplier bill {$billNo} is already entered");
        }
        $items = Core::lockItems(array_map(fn ($w) => is_array($w) ? Input::of($w)->id('item_id') : 0, $wanted));
        $lines = [];
        foreach ($wanted as $w) {
            if (! is_array($w)) {
                throw new PosError('Invalid data');
            }
            $wi = Input::of($w);
            $it = Core::one($items[$wi->id('item_id')] ?? null);
            $qty = $wi->milli('qty', $it->name.' qty', 1);
            $cost = $wi->paise('cost', 'Rate');
            $price = $wi->has('price') ? $wi->paise('price', 'Sale price') : (int) $it->price;
            $mrp = $wi->has('mrp') ? $wi->paise('mrp', 'MRP') : (int) $it->mrp;
            if ($mrp && $price > $mrp) {
                throw new PosError("{$it->name}: sale price exceeds MRP");
            }
            if ($price <= 0) {
                throw new PosError("{$it->name}: enter the sale price");
            }
            try {
                $expiry = $wi->date('expiry', $it->name.' expiry');
            } catch (PosError) {
                throw new PosError("{$it->name}: invalid expiry date");
            }
            $lines[] = ['item_id' => $it->id, 'qty' => $qty, 'cost' => $cost, 'amount' => Pos::halfUp($qty * $cost, 1000),
                'price' => $price, 'mrp' => $mrp, 'expiry' => $expiry];
        }
        $total = Pos::halfUp(array_sum(array_column($lines, 'amount')), 100) * 100;
        $paid = $d->paise('paid', 'Paid');
        if ($paid > $total) {
            throw new PosError('Paid amount is more than the bill');
        }
        $mode = $d->choice('mode', ['cash', 'upi', 'bank'], 'cash');
        $pid = DB::table('purchases')->insertGetId([
            'supplier_id' => $sup->id, 'bill_no' => $billNo, 'ts' => Pos::now(), 'user_id' => $user->id,
            'total' => $total, 'paid' => $paid, 'mode' => $mode,
        ]);
        $ref = $billNo !== '' ? $billNo : "P{$pid}";
        foreach ($lines as $x) {
            $it = DB::table('items')->where('id', $x['item_id'])->first(); // re-read: an item can appear twice
            $have = max((int) $it->stock, 0);
            $avg = Pos::halfUp($have * (int) $it->cost + $x['qty'] * $x['cost'], $have + $x['qty']); // weighted average
            DB::table('items')->where('id', $it->id)->update(['cost' => $avg, 'price' => $x['price'], 'mrp' => $x['mrp']]);
            DB::table('purchase_lines')->insert([
                'purchase_id' => $pid, 'item_id' => $it->id, 'qty' => $x['qty'], 'cost' => $x['cost'], 'amount' => $x['amount'],
                'gst_rate' => $it->gst_rate, 'expiry' => $x['expiry'],
            ]);
            Core::move($it->id, $x['qty'], 'purchase', $ref, $user->id);
        }
        Core::supplierLedger($sup->id, 'purchase', $total, '', $ref, $user->id);
        if ($paid) {
            Core::supplierLedger($sup->id, 'payment', -$paid, $mode, $ref, $user->id);
        }

        return ['id' => $pid, 'total' => $total];
    }

    public static function list(): array
    {
        $out = DB::table('purchases as p')->join('suppliers as s', 's.id', '=', 'p.supplier_id')
            ->orderByDesc('p.id')->limit(200)->get(['p.*', 's.name as supplier'])
            ->map(function ($r) {
                $r = (array) $r;
                $r['cancelled'] = (bool) $r['cancelled'];

                return $r;
            })->all();
        $lines = DB::table('purchase_lines as l')->join('items as i', 'i.id', '=', 'l.item_id')
            ->whereIn('l.purchase_id', array_column($out, 'id') ?: [0])->orderBy('l.id')
            ->get(['l.purchase_id', 'i.name', 'i.unit', 'l.qty', 'l.cost', 'l.amount', 'l.expiry'])->groupBy('purchase_id');
        foreach ($out as &$p) {
            $p['lines'] = ($lines[$p['id']] ?? collect())->map(fn ($l) => (array) $l)->values()->all();
        }

        return $out;
    }

    public static function cancel(User $user, int $id): array
    {
        $p = Core::one(DB::table('purchases')->where(['id' => $id, 'cancelled' => false])->lockForUpdate()->first(),
            'This entry is already cancelled');
        $ref = $p->bill_no !== '' ? $p->bill_no : "P{$p->id}";
        $lines = DB::table('purchase_lines')->where('purchase_id', $p->id)->get();
        Core::lockItems($lines->pluck('item_id')->all());
        foreach ($lines as $ln) {
            Core::move((int) $ln->item_id, -(int) $ln->qty, 'purchase cancel', $ref, $user->id);
        }
        // money already paid stays with the supplier as an advance
        Core::supplierLedger((int) $p->supplier_id, 'cancel', -(int) $p->total, '', $ref, $user->id);
        DB::table('purchases')->where('id', $p->id)->update(['cancelled' => true]);
        Core::audit($user->id, 'purchase cancel', "{$ref} ".Pos::rupees((int) $p->total));

        return ['ok' => true];
    }
}
