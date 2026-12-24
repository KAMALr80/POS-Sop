<?php

namespace App\Services;

use App\Models\User;
use App\Support\Features;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * The shop's plan: what it includes, when it ends, and buying or renewing it by UPI.
 * A UPI payment cannot be verified by this software: the owner sends the UTR, the provider's admin
 * matches it in their own bank app and approves (PlatformService::approve).
 */
final class SubscriptionService
{
    public const PLATFORM_DEFAULTS = [
        'upi_id' => '', 'payee' => '', 'qr_image' => '', 'phone' => '', 'whatsapp' => '', 'push_url' => '',
        'grace_days' => '7', 'trial_days' => '14', 'gst_bp' => '0',
        'vendor_name' => '', 'vendor_gstin' => '', 'vendor_address' => '',
    ];

    private const STARTER = ['credit', 'register', 'reports'];

    private const BUSINESS = [...self::STARTER, 'purchase', 'loyalty', 'stocktake', 'reorder', 'display', 'import'];

    /** Missing plans, settings and the free trial. Safe to run again. */
    public static function ensureDefaults(): void
    {
        foreach (self::PLATFORM_DEFAULTS as $k => $v) {
            DB::table('platform_settings')->insertOrIgnore(['key' => $k, 'value' => $v]);
        }
        if (! DB::table('plans')->exists()) {
            $plan = fn (string $code, string $name, string $tag, int $price, int $days, array $f, int $u, int $i, int $c, int $level) => DB::table('plans')->insert(['code' => $code, 'name' => $name, 'tagline' => $tag, 'price' => $price, 'period_days' => $days,
                'features' => json_encode($f), 'max_users' => $u, 'max_items' => $i, 'max_counters' => $c, 'level' => $level, 'popular' => $level === 2]);
            $plan('starter', 'Starter', 'For a small shop with one counter', 99_900, 90, self::STARTER, 2, 500, 1, 1);
            $plan('business', 'Business', 'For a growing store', 499_900, 365, self::BUSINESS, 5, 5000, 3, 2);
            $plan('enterprise', 'Enterprise', 'Every feature, no limits', 1_500_000, 365, array_keys(Features::ALL), 0, 0, 0, 3);
        }
        if (! DB::table('subscriptions')->exists()) {
            self::startTrial();
        }
    }

    /** The free trial has every feature: it uses the highest plan. */
    public static function startTrial(): void
    {
        $plan = DB::table('plans')->orderByDesc('level')->first();
        $days = (int) self::platform()['trial_days'];
        DB::table('subscriptions')->updateOrInsert(['id' => 1], [
            'plan_id' => $plan->id, 'trial' => true, 'suspended' => false, 'starts_at' => Pos::now(),
            'expires_at' => self::clock()->addDays($days), 'paid_amount' => 0, 'period_days' => $days,
        ]);
    }

    public static function clock(): CarbonImmutable
    {
        return CarbonImmutable::now(config('app.timezone'));
    }

    /** @return array<string,string> */
    public static function platform(): array
    {
        return array_merge(self::PLATFORM_DEFAULTS, DB::table('platform_settings')->pluck('value', 'key')->all());
    }

    public static function presentPlan(object $p): array
    {
        $d = (array) $p;
        foreach (['id', 'price', 'period_days', 'max_users', 'max_items', 'max_counters', 'level'] as $k) {
            $d[$k] = (int) $d[$k];
        }
        // a feature removed from the code is not shown; the order follows the code
        $d['features'] = array_values(array_intersect(array_keys(Features::ALL), json_decode($d['features'], true) ?: []));
        $d['popular'] = (bool) $d['popular'];
        $d['active'] = (bool) $d['active'];

        return $d;
    }

    // ---------- state and limits ----------

    /**
     * phase: trial | active | grace (ended, still working) | locked (view-only).
     *
     * @return array{plan:array,phase:string,suspended:bool,trial:bool,starts_at:string,expires_at:string,days_left:int,grace_left:int,paid_amount:int,period_days:int,features:list<string>}
     */
    public static function state(bool $lock = false): array
    {
        $q = DB::table('subscriptions')->where('id', 1);
        $s = Core::one($lock ? $q->lockForUpdate()->first() : $q->first(), 'Subscription is not set up. Run php artisan migrate.');
        $plan = self::presentPlan(DB::table('plans')->where('id', $s->plan_id)->first());
        $now = self::clock();
        $expires = CarbonImmutable::parse($s->expires_at, config('app.timezone'));
        $graceEnd = $expires->addDays((int) self::platform()['grace_days']);
        $phase = match (true) {
            (bool) $s->suspended => 'locked',
            $now < $expires => $s->trial ? 'trial' : 'active',
            $now < $graceEnd => 'grace',
            default => 'locked',
        };
        $days = fn (CarbonImmutable $until) => $until <= $now ? 0 : (int) ceil($now->diffInSeconds($until) / 86400);

        return [
            'plan' => $plan, 'phase' => $phase, 'suspended' => (bool) $s->suspended, 'trial' => (bool) $s->trial,
            'starts_at' => $s->starts_at, 'expires_at' => $s->expires_at,
            'days_left' => $days($expires), 'grace_left' => $phase === 'grace' ? $days($graceEnd) : 0,
            'paid_amount' => (int) $s->paid_amount, 'period_days' => (int) $s->period_days, 'features' => $plan['features'],
        ];
    }

    public static function has(string $feature): bool
    {
        return in_array($feature, self::state()['features'], true);
    }

    public static function needFeature(string $feature): void
    {
        $st = self::state();
        if (! in_array($feature, $st['features'], true)) {
            throw new PosError(Features::ALL[$feature]." is not in your {$st['plan']['name']} plan. The owner can upgrade under Subscription.", 402);
        }
    }

    public static function needActive(): void
    {
        $st = self::state();
        if ($st['phase'] === 'locked') {
            throw new PosError($st['suspended']
                ? 'Your subscription is on hold, so the shop is view-only. Please contact your POS provider.'
                : 'Your subscription has ended, so the shop is view-only. The owner can renew under Subscription.', 402);
        }
    }

    /** Refuse one more user / item when the plan is full. Call inside a transaction. */
    public static function needRoom(string $what): void
    {
        $plan = self::state()['plan'];
        $max = $plan["max_{$what}"];
        if (! $max) {
            return;
        }
        DB::table('subscriptions')->where('id', 1)->lockForUpdate()->first(); // two counters adding at once
        if (DB::table($what)->where('active', true)->count() >= $max) {
            throw new PosError("Your {$plan['name']} plan allows {$max} {$what}. The owner can upgrade under Subscription.", 402);
        }
    }

    /** The plan limits how many different counters can bill on one day. */
    public static function needCounter(string $counter): void
    {
        $plan = self::state()['plan'];
        if (! $plan['max_counters']) {
            return;
        }
        $used = DB::table('sales')->where('ts', '>=', Pos::today()->toDateTimeString())->distinct()->pluck('counter')
            ->map(fn ($c) => mb_strtolower($c))->all();
        if (! in_array(mb_strtolower($counter), $used, true) && count($used) >= $plan['max_counters']) {
            throw new PosError("Your {$plan['name']} plan allows {$plan['max_counters']} counter".($plan['max_counters'] === 1 ? '' : 's')
                .' a day, and '.implode(', ', $used).' already billed today. The owner can upgrade under Subscription.', 402);
        }
    }

    // ---------- the shop's screens ----------

    /** For every signed-in user: which screens are on, and the renewal banner. Money only for the owner. */
    public static function status(User $user): array
    {
        $st = self::state();
        $out = ['phase' => $st['phase'], 'suspended' => $st['suspended'], 'trial' => $st['trial'], 'plan_name' => $st['plan']['name'],
            'features' => $st['features'], 'expires_at' => $st['expires_at'], 'days_left' => $st['days_left'], 'grace_left' => $st['grace_left'],
            'waiting' => false, 'rejected' => null, 'admin_managed' => DB::table('admins')->exists()];
        if ($user->isOwner()) {
            $last = DB::table('subscription_orders')->whereIn('status', ['submitted', 'approved', 'rejected'])->orderByDesc('id')->first();
            $out['waiting'] = $last?->status === 'submitted';
            $out['rejected'] = $last?->status === 'rejected' ? ['order_no' => $last->order_no, 'reason' => $last->reason] : null;
        }

        return $out;
    }

    public static function overview(): array
    {
        $p = self::platform();
        $open = DB::table('subscription_orders')->whereIn('status', ['created', 'submitted'])->orderByDesc('id')->first();

        return [
            'state' => self::state(),
            'usage' => ['users' => DB::table('users')->where('active', true)->count(), 'items' => DB::table('items')->where('active', true)->count(),
                'counters' => DB::table('sales')->where('ts', '>=', Pos::today()->toDateTimeString())->distinct()->count('counter')],
            'plans' => DB::table('plans')->where('active', true)->orderBy('level')->orderBy('price')->get()->map(self::presentPlan(...))->all(),
            'features' => Features::list(), 'always' => Features::ALWAYS,
            'open' => $open ? self::presentOrder($open) : null,
            'orders' => DB::table('subscription_orders')->whereIn('status', ['submitted', 'approved', 'rejected'])->orderByDesc('id')->limit(50)->get()
                ->map(self::presentOrder(...))->all(),
            'can_pay' => $p['upi_id'] !== '' || $p['qr_image'] !== '',
            'pay' => ['upi_id' => $p['upi_id'], 'payee' => $p['payee'] ?: $p['vendor_name'], 'qr_image' => $p['qr_image']],
            'contact' => ['phone' => $p['phone'], 'whatsapp' => $p['whatsapp']],
        ];
    }

    public static function presentOrder(object $o): array
    {
        $d = (array) $o;
        unset($d['utr_lock'], $d['coupon_id']);
        foreach (['id', 'plan_id', 'period_days', 'price', 'credit', 'discount', 'amount', 'gst_bp', 'user_id'] as $k) {
            $d[$k] = (int) $d[$k];
        }

        return $d;
    }

    /** Price of a plan now: money left on the current plan comes off an upgrade, then the coupon. */
    public static function quote(array $data, bool $lock = false): array
    {
        $d = Input::of($data);
        $st = self::state($lock);
        $row = DB::table('plans')->where('id', $d->id('plan_id'))->where('active', true)->first();
        $plan = self::presentPlan(Core::one($row, 'Plan not found'));
        $cur = $st['plan'];
        $credit = 0;
        if (! $st['trial'] && $st['days_left'] > 0 && $plan['id'] !== $cur['id']) {
            if ($plan['level'] < $cur['level']) {
                throw new PosError("You can move to {$plan['name']} after your {$cur['name']} plan ends on ".self::day($st['expires_at']).'.');
            }
            if ($st['period_days']) {
                $credit = min($plan['price'], Pos::halfUp($st['paid_amount'] * min($st['days_left'], $st['period_days']), $st['period_days']));
            }
        }
        $code = mb_strtoupper($d->text('coupon', limit: 20));
        $coupon = null;
        $discount = 0;
        if ($code !== '') {
            $coupon = DB::table('coupons')->where('code', $code)->where('active', true)->first();
            if (! $coupon || ($coupon->valid_to && $coupon->valid_to < Pos::today()->toDateString())
                || ($coupon->max_uses && $coupon->used >= $coupon->max_uses)) {
                throw new PosError('This coupon is not valid');
            }
            $discount = $coupon->percent ? Pos::halfUp(($plan['price'] - $credit) * (int) $coupon->percent, 100) : (int) $coupon->flat;
            $discount = min($discount, $plan['price'] - $credit);
        }

        return ['plan_id' => $plan['id'], 'plan_name' => $plan['name'], 'period_days' => $plan['period_days'], 'price' => $plan['price'],
            'credit' => $credit, 'discount' => $discount, 'coupon_id' => $coupon?->id, 'coupon_code' => $coupon->code ?? '',
            'amount' => $plan['price'] - $credit - $discount];
    }

    private static function day(string $ts): string
    {
        return CarbonImmutable::parse($ts)->format('j M Y');
    }

    public static function checkout(User $user, array $data): array
    {
        $q = self::quote($data, true); // locks the subscription row: one checkout or approval at a time
        if (DB::table('subscription_orders')->where('status', 'submitted')->exists()) {
            throw new PosError('A payment is already waiting for approval. Please wait for it before starting another.', 409);
        }
        DB::table('subscription_orders')->where('status', 'created')->update(['status' => 'cancelled']);
        $id = DB::table('subscription_orders')->insertGetId($q + [
            'order_no' => self::number('order_no', 'ORD'), 'status' => 'created', 'user_id' => $user->id, 'user_name' => $user->name,
            'created_at' => Pos::now(),
        ]);

        return self::order($id);
    }

    public static function order(int $id): array
    {
        return self::presentOrder(Core::one(DB::table('subscription_orders')->where('id', $id)->first(), 'Order not found'));
    }

    /** "I have paid": sends the UTR to the admin. Can be sent again to correct a typing mistake until it is decided. */
    public static function submit(User $user, int $id, array $data): array
    {
        self::state(true);
        $o = Core::one(DB::table('subscription_orders')->where('id', $id)->lockForUpdate()->first(), 'Order not found');
        if (! in_array($o->status, ['created', 'submitted'], true)) {
            throw new PosError("This order is already {$o->status}");
        }
        $d = Input::of($data);
        $utr = preg_replace('/\s+/', '', $d->text('utr', limit: 30));
        if ((int) $o->amount > 0 && ! preg_match('/^\d{12}$/', $utr)) {
            throw new PosError('Enter the 12-digit UTR (reference number) shown in your UPI app after paying');
        }
        $utr = (int) $o->amount > 0 ? $utr : '';
        if ($utr !== '' && DB::table('subscription_orders')->where('utr_lock', $utr)->where('id', '<>', $id)->exists()) {
            throw new PosError('This UTR was already used for another payment');
        }
        DB::table('subscription_orders')->where('id', $id)->update(['status' => 'submitted', 'utr' => $utr, 'utr_lock' => $utr ?: null,
            'note' => $d->text('note'), 'submitted_at' => Pos::now(), 'user_id' => $user->id, 'user_name' => $user->name]);
        $body = Core::settings()['shop_name'].' says '.Pos::rupees((int) $o->amount)." is paid for {$o->plan_name}".($utr ? " (UTR {$utr})" : '')
            .'. Check your bank app, then approve.';
        PlatformService::notify($o->status === 'created' ? 'Payment to check' : 'UTR corrected', $body, $id);

        return self::order($id);
    }

    public static function cancel(int $id): array
    {
        DB::table('subscription_orders')->where('id', $id)->where('status', 'created')->update(['status' => 'cancelled']);

        return ['ok' => true];
    }

    public static function invoice(int $id): array
    {
        $o = self::order($id);
        if ($o['status'] !== 'approved') {
            throw PosError::notFound('The invoice is ready after the payment is approved');
        }
        $p = self::platform();
        $shop = Core::settings();
        [$taxable, $cgst, $sgst] = Pos::splitTax($o['amount'], $o['gst_bp']);

        return ['order' => $o, 'taxable' => $taxable, 'gst' => $cgst + $sgst,
            'vendor' => ['name' => $p['vendor_name'] ?: $p['payee'], 'gstin' => $p['vendor_gstin'], 'address' => $p['vendor_address']],
            'shop' => ['name' => $shop['shop_name'], 'address' => $shop['address'], 'gstin' => $shop['gstin']]];
    }

    /** Consecutive per financial year, counted from the orders themselves (a shop restore does not touch them). Needs the subscription lock. */
    public static function number(string $column, string $prefix): string
    {
        $head = $prefix.Pos::fyCode().'/';
        $max = (int) DB::table('subscription_orders')->where($column, 'like', $head.'%')
            ->max(DB::raw("CAST(SUBSTRING({$column}, ".(strlen($head) + 1).') AS UNSIGNED)'));

        return sprintf('%s%06d', $head, $max + 1);
    }

    /** Switch an approved order on. Renewing the same plan early adds to the end date; anything else starts now. */
    public static function activate(object $o): void
    {
        $st = self::state();
        $now = self::clock();
        $renew = ! $st['trial'] && $st['days_left'] > 0 && $st['plan']['id'] === (int) $o->plan_id;
        $from = $renew ? CarbonImmutable::parse($st['expires_at'], config('app.timezone')) : $now;
        DB::table('subscriptions')->where('id', 1)->update([
            'plan_id' => $o->plan_id, 'trial' => false, 'suspended' => false,
            'starts_at' => $renew ? $st['starts_at'] : $now->toDateTimeString(),
            'expires_at' => $from->addDays((int) $o->period_days)->toDateTimeString(),
            // an upgrade paid partly with credit is worth its full price less the coupon
            'paid_amount' => ($renew ? $st['paid_amount'] : 0) + (int) $o->amount + (int) $o->credit,
            'period_days' => ($renew ? $st['period_days'] : 0) + (int) $o->period_days,
        ]);
    }
}
