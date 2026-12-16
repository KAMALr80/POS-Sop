<?php

namespace App\Services;

use App\Models\User;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Illuminate\Support\Facades\DB;

/** Cash register shifts and expenses. Ported from features.py. */
final class CashService
{
    public const EXPENSE_CATEGORIES = ['rent', 'electricity', 'salary', 'transport', 'refreshments', 'repair', 'other'];

    /** Cash in and out of this user's drawer during the shift. */
    public static function shiftCash(object $shift): array
    {
        $range = [$shift->opened, $shift->closed ?? '9999-12-31 23:59:59'];
        $sum = fn (string $table, string $col, ?\Closure $extra = null) => (int) DB::table($table)
            ->where('user_id', $shift->user_id)->whereBetween('ts', $range)
            ->when($extra, $extra)->sum($col);
        $parts = [
            'opening' => (int) $shift->opening,
            'sales' => $sum('sales', 'cash'),
            'udhaar' => -$sum('customer_ledger', 'amount', fn ($q) => $q->where(['kind' => 'payment', 'mode' => 'cash'])),
            'returns' => -$sum('sale_returns', 'cash'),
            'supplier' => $sum('supplier_ledger', 'amount', fn ($q) => $q->where(['kind' => 'payment', 'mode' => 'cash'])),
            'expenses' => -$sum('expenses', 'amount', fn ($q) => $q->where(['mode' => 'cash', 'deleted' => false])),
        ];
        $parts['expected'] = array_sum($parts);

        return $parts;
    }

    private static function openShift(User $user, bool $lock = false): ?object
    {
        return DB::table('shifts')->where('user_id', $user->id)->whereNull('closed')
            ->when($lock, fn ($q) => $q->lockForUpdate())->first();
    }

    public static function shift(User $user): array
    {
        $cur = self::openShift($user);
        if ($cur) {
            $cur->cash = self::shiftCash($cur);
        }
        $history = DB::table('shifts as s')->join('users as u', 'u.id', '=', 's.user_id')->whereNotNull('s.closed')
            ->when(! $user->isOwner(), fn ($q) => $q->where('s.user_id', $user->id))
            ->orderByDesc('s.id')->limit($user->isOwner() ? 60 : 10)->get(['s.*', 'u.name as user'])
            ->map(fn ($r) => (array) $r)->all();

        return ['current' => $cur ? (array) $cur : null, 'history' => $history];
    }

    public static function open(User $user, array $data): array
    {
        // lock this user's row so two tabs cannot open two registers
        DB::table('users')->where('id', $user->id)->lockForUpdate()->first();
        if (self::openShift($user)) {
            throw new PosError('Your register is already open');
        }
        DB::table('shifts')->insert(['user_id' => $user->id, 'opened' => Pos::now(),
            'opening' => Input::of($data)->paise('opening', 'Opening cash')]);

        return ['ok' => true];
    }

    public static function close(User $user, array $data): array
    {
        $d = Input::of($data);
        $cur = self::openShift($user, true) ?? throw new PosError('No register is open');
        if (! $d->has('counted')) {
            throw new PosError('Count the drawer and enter the cash');
        }
        $counted = $d->paise('counted', 'Cash');
        $cur->closed = Pos::now();
        $expected = self::shiftCash($cur)['expected'];
        DB::table('shifts')->where('id', $cur->id)->update([
            'closed' => $cur->closed, 'expected' => $expected, 'counted' => $counted, 'note' => $d->text('note'),
        ]);
        if ($counted !== $expected) {
            Core::audit($user->id, 'register difference', 'Expected '.Pos::rupees($expected).', counted '.Pos::rupees($counted));
        }

        return ['expected' => $expected, 'counted' => $counted, 'difference' => $counted - $expected];
    }

    public static function addExpense(User $user, array $data): array
    {
        $d = Input::of($data);
        $id = DB::table('expenses')->insertGetId([
            'ts' => Pos::now(), 'category' => $d->choice('category', self::EXPENSE_CATEGORIES, 'other'),
            'amount' => $d->paise('amount', 'Amount', 1), 'mode' => $d->choice('mode', ['cash', 'upi', 'bank'], 'cash'),
            'note' => $d->text('note'), 'user_id' => $user->id,
        ]);

        return ['id' => $id];
    }

    public static function deleteExpense(User $user, int $id): array
    {
        $e = Core::one(DB::table('expenses')->where(['id' => $id, 'deleted' => false])->lockForUpdate()->first());
        DB::table('expenses')->where('id', $id)->update(['deleted' => true]);
        Core::audit($user->id, 'expense deleted', "{$e->category} ".Pos::rupees((int) $e->amount)." {$e->note}");

        return ['ok' => true];
    }

    public static function expenses(User $user, array $q): array
    {
        [$from, $to] = Input::of($q)->range();

        return DB::table('expenses as e')->join('users as u', 'u.id', '=', 'e.user_id')
            ->where('e.deleted', false)->whereBetween('e.ts', [$from.' 00:00:00', $to.' 23:59:59'])
            ->when(! $user->isOwner(), fn ($q) => $q->where('e.user_id', $user->id))
            ->orderByDesc('e.id')->get(['e.*', 'u.name as user'])
            ->map(fn ($r) => (array) $r)->all();
    }
}
