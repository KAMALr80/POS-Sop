<?php

namespace App\Services;

use App\Models\User;
use App\Support\Input;
use App\Support\PosError;
use Illuminate\Support\Facades\DB;

/** Customers (credit ledger, points) and suppliers (payable ledger). Ported from logic.py and more.py. */
final class PartyService
{
    private static function cast(object $r, array $ints): array
    {
        $r = (array) $r;
        foreach ($ints as $k) {
            if (array_key_exists($k, $r) && $r[$k] !== null) {
                $r[$k] = (int) $r[$k];
            }
        }

        return $r;
    }

    public static function customers(): array
    {
        return DB::table('customers as c')
            ->leftJoin('customer_ledger as l', 'l.customer_id', '=', 'c.id')
            ->groupBy('c.id', 'c.name', 'c.phone', 'c.gstin', 'c.address', 'c.credit_limit')
            ->orderBy('c.name')
            ->get(['c.*', DB::raw('COALESCE(SUM(l.amount),0) AS balance'), DB::raw('MAX(l.ts) AS last')])
            ->map(fn ($r) => self::cast($r, ['id', 'credit_limit', 'balance']))->all();
    }

    public static function saveCustomer(User $user, array $data, int $id = 0): array
    {
        $d = Input::of($data);
        $vals = ['name' => $d->text('name', 'Name', true), 'phone' => $d->text('phone', limit: 15),
            'gstin' => Input::gstin($d->raw('gstin')), 'address' => $d->text('address')];
        $owner = $user->isOwner();
        if ($id) {
            Core::lockCustomer($id);
            DB::table('customers')->where('id', $id)->update($vals);
        } else {
            $opening = $d->paise('opening', 'Opening credit');
            if ($opening && ! $owner) {
                throw PosError::forbidden('Only the owner can set opening credit');
            }
            $id = DB::table('customers')->insertGetId($vals);
            if ($opening) {
                Core::customerLedger($id, 'opening', $opening, '', '', $user->id);
            }
        }
        if ($owner && $d->has('credit_limit')) {
            DB::table('customers')->where('id', $id)->update(['credit_limit' => $d->paise('credit_limit', 'Limit')]);
        }

        return ['id' => $id];
    }

    public static function customerLedger(int $id): array
    {
        Core::one(DB::table('customers')->where('id', $id)->first(), 'Customer not found');

        return DB::table('customer_ledger as l')->join('users as u', 'u.id', '=', 'l.user_id')
            ->where('l.customer_id', $id)->orderBy('l.id')->get(['l.*', 'u.name as user'])
            ->map(fn ($r) => self::cast($r, ['id', 'customer_id', 'amount', 'user_id']))->all();
    }

    public static function customerPay(User $user, int $id, array $data): array
    {
        $d = Input::of($data);
        $cust = Core::lockCustomer($id);
        $amt = $d->paise('amount', 'Amount', 1);
        $mode = $d->choice('mode', ['cash', 'upi', 'card'], 'cash');
        Core::customerLedger($cust->id, 'payment', -$amt, $mode, $d->text('note'), $user->id);

        return ['balance' => Core::customerBalance($cust->id)];
    }

    public static function loyalty(int $id): array
    {
        return ['points' => Core::pointBalance($id), 'point_value' => SaleService::pointValue(Core::settings())];
    }

    public static function customerProfile(int $id): array
    {
        $cust = Core::one(DB::table('customers')->where('id', $id)->first(), 'Customer not found');
        $stats = DB::table('sales')->where('customer_id', $id)
            ->selectRaw('COUNT(*) visits, COALESCE(SUM(total),0) spent, MAX(ts) last')->first();
        $returned = (int) DB::table('sale_returns as t')->join('sales as s', 's.id', '=', 't.sale_id')
            ->where('s.customer_id', $id)->sum('t.total');

        return [
            'customer' => self::cast($cust, ['id', 'credit_limit']),
            'stats' => ['visits' => (int) $stats->visits, 'spent' => (int) $stats->spent - $returned, 'last' => $stats->last],
            'points' => Core::pointBalance($id),
            'balance' => Core::customerBalance($id),
            'bills' => DB::table('sales')->where('customer_id', $id)->orderByDesc('id')->limit(30)
                ->get(['id', 'invoice_no', 'ts', 'total', 'credit'])->map(fn ($r) => (array) $r)->all(),
            'top' => DB::table('sale_lines as l')->join('sales as s', 's.id', '=', 'l.sale_id')
                ->where('s.customer_id', $id)->groupBy('l.item_id')
                ->orderByDesc('amount')->limit(10)
                ->get([DB::raw('MAX(l.name) AS name'), DB::raw('MAX(l.unit) AS unit'),
                    DB::raw('SUM(l.qty) AS qty'), DB::raw('SUM(l.amount) AS amount')])
                ->map(fn ($r) => self::cast($r, ['qty', 'amount']))->all(),
        ];
    }

    public static function suppliers(): array
    {
        return DB::table('suppliers as s')
            ->leftJoin('supplier_ledger as l', 'l.supplier_id', '=', 's.id')
            ->groupBy('s.id', 's.name', 's.phone', 's.gstin', 's.address')
            ->orderBy('s.name')
            ->get(['s.*', DB::raw('COALESCE(SUM(l.amount),0) AS balance')])
            ->map(fn ($r) => self::cast($r, ['id', 'balance']))->all();
    }

    public static function saveSupplier(User $user, array $data, int $id = 0): array
    {
        $d = Input::of($data);
        $vals = ['name' => $d->text('name', 'Name', true), 'phone' => $d->text('phone', limit: 15),
            'gstin' => Input::gstin($d->raw('gstin')), 'address' => $d->text('address')];
        if ($id) {
            Core::one(DB::table('suppliers')->where('id', $id)->lockForUpdate()->first());
            DB::table('suppliers')->where('id', $id)->update($vals);
        } else {
            $id = DB::table('suppliers')->insertGetId($vals);
            $opening = $d->paise('opening', 'Opening balance');
            if ($opening) {
                Core::supplierLedger($id, 'opening', $opening, '', '', $user->id);
            }
        }

        return ['id' => $id];
    }

    public static function supplierLedger(int $id): array
    {
        Core::one(DB::table('suppliers')->where('id', $id)->first(), 'Supplier not found');

        return DB::table('supplier_ledger as l')->join('users as u', 'u.id', '=', 'l.user_id')
            ->where('l.supplier_id', $id)->orderBy('l.id')->get(['l.*', 'u.name as user'])
            ->map(fn ($r) => self::cast($r, ['id', 'supplier_id', 'amount', 'user_id']))->all();
    }

    public static function supplierPay(User $user, int $id, array $data): array
    {
        $d = Input::of($data);
        $s = Core::one(DB::table('suppliers')->where('id', $id)->lockForUpdate()->first());
        $amt = $d->paise('amount', 'Amount', 1);
        $mode = $d->choice('mode', ['cash', 'upi', 'bank'], 'cash');
        Core::supplierLedger($s->id, 'payment', -$amt, $mode, $d->text('note'), $user->id);

        return ['balance' => Core::supplierBalance($s->id)];
    }
}
