<?php

namespace App\Services;

use App\Models\User;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/** Settings, staff, first-time setup. Ported from logic.py and server.py. */
final class AdminService
{
    public static function saveSettings(User $user, array $data): array
    {
        $st = Core::settings();
        foreach ($st as $k => $old) {
            if (! array_key_exists($k, $data)) {
                continue;
            }
            $v = Input::cleanText($data[$k], $k, false, 300);
            if ($k === 'gstin') {
                $v = Input::gstin($v);
            }
            if ($k === 'scheme' && ! in_array($v, ['regular', 'composition', 'unregistered'], true)) {
                throw new PosError('Invalid GST type');
            }
            if ($k === 'upi_id' && $v !== '' && ! preg_match('/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/', $v)) {
                throw new PosError('A UPI ID looks like name@bank');
            }
            if (in_array($k, ['loyalty_per100', 'point_value'], true)) {
                $milli = Pos::parseDecimal($v, 1000);
                if ($milli === null) {
                    throw new PosError("{$k}: not a valid number");
                }
                if ($milli < 0 || $milli > 1_000_000) {
                    throw new PosError("{$k}: must be between 0 and 1000");
                }
                $v = Pos::qty($milli);
            }
            if ($k === 'paper' && ! in_array($v, ['58', '80', 'A4'], true)) {
                throw new PosError('Invalid paper size');
            }
            if ($k === 'block_negative_stock' && ! in_array($v, ['0', '1'], true)) {
                throw new PosError('Invalid stock setting');
            }
            if ($v !== $old) {
                Core::audit($user->id, 'setting changed', "{$k}: {$old} to {$v}");
            }
            DB::table('settings')->updateOrInsert(['key' => $k], ['value' => $v]);
        }

        return Core::settings();
    }

    public static function checkPin(mixed $pin): string
    {
        $pin = is_string($pin) || is_int($pin) ? (string) $pin : '';
        if (mb_strlen($pin) < 4) {
            throw new PosError('PIN/password must be at least 4 characters');
        }
        if (strlen($pin) > 72) {
            throw new PosError('PIN/password is too long');
        }

        return $pin;
    }

    public static function users(): array
    {
        return DB::table('users')->orderBy('id')->get(['id', 'name', 'email', 'role', 'active'])
            ->map(fn ($u) => ['id' => (int) $u->id, 'name' => $u->name, 'email' => $u->email ?? '', 'role' => $u->role, 'active' => (bool) $u->active])->all();
    }

    public static function saveUser(User $me, array $data, int $id = 0): array
    {
        $d = Input::of($data);
        $role = $d->raw('role') === 'owner' ? 'owner' : 'cashier';
        $active = ! in_array($d->raw('active', true), [0, false, '0'], true);
        if (! $id) {
            $name = $d->text('name', 'Name', true, 30);
            if ($role === 'owner') {
                self::ownersByProvider();
            }
            SubscriptionService::needRoom('users');
            if (DB::table('users')->where('name', $name)->orWhere('email', $name)->exists()) {
                throw new PosError('A user with this name already exists');
            }
            User::create(['name' => $name, 'role' => $role, 'pin_hash' => Hash::make(self::checkPin($d->raw('pin'))), 'active' => true]);
            Core::audit($me->id, 'new user', "{$name} ({$role})");

            return ['ok' => true];
        }
        if ($id === $me->id && ($role !== 'owner' || ! $active)) {
            throw new PosError('You cannot disable or demote yourself');
        }
        $u = User::query()->lockForUpdate()->find($id) ?? throw PosError::notFound();
        if (($u->isOwner() || $role === 'owner') && ($d->has('pin') || $role !== $u->role || $active !== $u->active)) {
            self::ownersByProvider();
        }
        if ($active && ! $u->active) {
            SubscriptionService::needRoom('users');
        }
        $u->role = $role;
        $u->active = $active;
        if ($d->has('pin')) {
            $u->pin_hash = Hash::make(self::checkPin($d->raw('pin')));
        }
        $u->save();
        Core::audit($me->id, 'user changed', "{$u->name}: {$role}, ".($active ? 'active' : 'disabled').($d->has('pin') ? ', new PIN' : ''));
        if ($id !== $me->id) {
            $u->tokens()->delete(); // log them out everywhere
        }

        return ['ok' => true];
    }

    /** Once the provider's admin account exists, owner logins are changed only in the admin console. */
    private static function ownersByProvider(): void
    {
        if (DB::table('admins')->exists()) {
            throw PosError::forbidden('Owner logins are changed by your POS provider (admin console)');
        }
    }

    /** Create the owner on a fresh install. */
    public static function setup(array $data): User
    {
        $d = Input::of($data);
        // lock the settings so two setup requests cannot both create an owner
        Core::ensureSettings();
        DB::table('settings')->where('key', 'shop_name')->lockForUpdate()->first();
        if (DB::table('users')->exists()) {
            throw PosError::forbidden('Setup is already done');
        }
        $user = User::create(['name' => $d->text('name', 'Name', true, 30), 'role' => 'owner',
            'pin_hash' => Hash::make(self::checkPin($d->raw('pin'))), 'active' => true]);
        $shop = array_intersect_key($data, array_flip(['shop_name', 'gstin', 'scheme']));
        if (($shop['shop_name'] ?? '') === '') {
            unset($shop['shop_name']);
        }
        self::saveSettings($user, $shop);
        if (! DB::table('subscription_orders')->exists() && SubscriptionService::state()['trial']) {
            SubscriptionService::startTrial(); // the free days count from the first use, not from the installation
        }

        return $user;
    }
}
