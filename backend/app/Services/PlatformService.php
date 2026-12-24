<?php

namespace App\Services;

use App\Models\Admin;
use App\Models\User;
use App\Support\Features;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Throwable;

/** The provider's admin console: payments, plans, coupons, payment details and the shop's logins. */
final class PlatformService
{
    public static function log(Admin $admin, string $action, string $detail = ''): void
    {
        DB::table('admin_logs')->insert(['ts' => Pos::now(), 'admin' => $admin->email, 'action' => $action, 'detail' => mb_substr($detail, 0, 300)]);
    }

    // ---------- admin accounts ----------

    public static function email(mixed $v): string
    {
        $email = mb_strtolower(Input::cleanText($v, 'Email', true, 120));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new PosError('Enter a valid email address');
        }

        return $email;
    }

    public static function password(mixed $v): string
    {
        $v = is_string($v) ? $v : '';
        if (mb_strlen($v) < 8) {
            throw new PosError('The password must be at least 8 characters');
        }
        if (strlen($v) > 72) {
            throw new PosError('The password is too long');
        }

        return $v;
    }

    /** The first admin only. Later: `php artisan pos:admin` on the server resets a forgotten password. */
    public static function setup(array $data): Admin
    {
        DB::table('subscriptions')->where('id', 1)->lockForUpdate()->first();
        if (Admin::query()->exists()) {
            throw PosError::forbidden('The admin account already exists');
        }
        $admin = Admin::create(['name' => Input::cleanText($data['name'] ?? '', 'Name', true, 40),
            'email' => self::email($data['email'] ?? ''), 'password' => Hash::make(self::password($data['password'] ?? ''))]);
        self::log($admin, 'admin account created');

        return $admin;
    }

    /** Change my own name, email or password. Needs the current password; other devices are signed out. */
    public static function saveAccount(Admin $admin, array $data): array
    {
        $d = Input::of($data);
        if (! Hash::check((string) $d->text('current', limit: 200), $admin->password)) {
            throw PosError::forbidden('The current password is wrong');
        }
        $changed = [];
        if ($d->has('name') && $d->text('name', limit: 40) !== $admin->name) {
            $admin->name = $d->text('name', limit: 40);
            $changed[] = 'name';
        }
        if ($d->has('email') && ($email = self::email($d->raw('email'))) !== $admin->email) {
            if (Admin::query()->where('email', $email)->exists()) {
                throw new PosError('This email is already used');
            }
            $admin->email = $email;
            $changed[] = 'email';
        }
        if ($d->has('password')) {
            $admin->password = Hash::make(self::password($d->raw('password')));
            $changed[] = 'password';
        }
        $admin->save();
        if (array_intersect($changed, ['email', 'password'])) {
            $admin->tokens()->where('id', '<>', $admin->currentAccessToken()->id ?? 0)->delete();
        }
        self::log($admin, 'own account changed', implode(', ', $changed));

        return ['admin' => $admin->toPublic()];
    }

    // ---------- overview and payments ----------

    public static function overview(): array
    {
        $approved = DB::table('subscription_orders')->where('status', 'approved')->orderBy('decided_at')->get(['decided_at', 'amount', 'plan_name']);
        $start = Pos::today()->startOfMonth();
        $months = [];
        for ($i = 11; $i >= 0; $i--) {
            $months[$start->subMonths($i)->format('Y-m')] = 0;
        }
        $plans = [];
        foreach ($approved as $o) {
            $m = substr($o->decided_at, 0, 7);
            if (isset($months[$m])) {
                $months[$m] += (int) $o->amount;
            }
            $plans[$o->plan_name] ??= ['name' => $o->plan_name, 'orders' => 0, 'amount' => 0];
            $plans[$o->plan_name]['orders']++;
            $plans[$o->plan_name]['amount'] += (int) $o->amount;
        }
        $p = SubscriptionService::platform();

        return [
            'shop' => Core::settings()['shop_name'], 'has_shop' => DB::table('users')->exists(),
            'state' => SubscriptionService::state(),
            'usage' => ['users' => DB::table('users')->where('active', true)->count(), 'items' => DB::table('items')->where('active', true)->count()],
            'pending' => self::payments(['status' => 'submitted']),
            'unread' => DB::table('admin_notifications')->whereNull('read_at')->count(),
            'revenue_month' => $months[$start->format('Y-m')], 'revenue_total' => (int) $approved->sum('amount'), 'approved' => $approved->count(),
            'months' => array_map(fn ($m, $a) => ['month' => $m, 'amount' => $a], array_keys($months), $months),
            'by_plan' => array_values($plans),
            'can_pay' => $p['upi_id'] !== '' || $p['qr_image'] !== '',
        ];
    }

    /** Small and frequent: the console asks this every few seconds to ring the bell. */
    public static function pulse(): array
    {
        $o = DB::table('subscription_orders')->where('status', 'submitted')->orderByDesc('submitted_at')->first();

        return ['pending' => DB::table('subscription_orders')->where('status', 'submitted')->count(),
            'unread' => DB::table('admin_notifications')->whereNull('read_at')->count(),
            'latest_alert' => (int) DB::table('admin_notifications')->max('id'),
            'latest' => $o ? ['amount' => (int) $o->amount, 'plan_name' => $o->plan_name, 'utr' => $o->utr] : null];
    }

    public static function payments(array $q): array
    {
        $status = $q['status'] ?? '';
        $list = in_array($status, ['submitted', 'approved', 'rejected'], true) ? [$status] : ['submitted', 'approved', 'rejected'];

        return DB::table('subscription_orders')->whereIn('status', $list)->orderByDesc('id')->limit(300)->get()
            ->map(SubscriptionService::presentOrder(...))->all();
    }

    private static function waiting(int $id): object
    {
        DB::table('subscriptions')->where('id', 1)->lockForUpdate()->first();
        $o = Core::one(DB::table('subscription_orders')->where('id', $id)->lockForUpdate()->first(), 'Payment not found');
        if ($o->status !== 'submitted') {
            throw new PosError("This payment is already {$o->status}", 409);
        }

        return $o;
    }

    public static function approve(Admin $admin, int $id): array
    {
        $o = self::waiting($id);
        DB::table('subscription_orders')->where('id', $id)->update(['status' => 'approved', 'decided_at' => Pos::now(), 'decided_by' => $admin->email,
            'invoice_no' => SubscriptionService::number('invoice_no', 'SUB'), 'gst_bp' => (int) SubscriptionService::platform()['gst_bp']]);
        SubscriptionService::activate($o);
        if ($o->coupon_id) {
            DB::table('coupons')->where('id', $o->coupon_id)->increment('used');
        }
        self::log($admin, 'payment approved', "{$o->order_no}: ".Pos::rupees((int) $o->amount)." for {$o->plan_name}, UTR ".($o->utr ?: '-'));

        return SubscriptionService::order($id);
    }

    public static function reject(Admin $admin, int $id, array $data): array
    {
        $reason = Input::of($data)->text('reason', 'Reason', true);
        $o = self::waiting($id);
        DB::table('subscription_orders')->where('id', $id)->update(['status' => 'rejected', 'decided_at' => Pos::now(), 'decided_by' => $admin->email,
            'reason' => $reason, 'utr_lock' => null]);
        self::log($admin, 'payment rejected', "{$o->order_no}: {$reason}");

        return SubscriptionService::order($id);
    }

    // ---------- the shop's subscription by hand ----------

    public static function saveSubscription(Admin $admin, array $data): array
    {
        $d = Input::of($data);
        $st = SubscriptionService::state(true);
        switch ($d->raw('action')) {
            case 'grant':
                $plan = Core::one(DB::table('plans')->where('id', $d->id('plan_id'))->first(), 'Plan not found');
                $days = Input::integer($d->raw('days'), 'Days', 1, 3650);
                $now = SubscriptionService::clock();
                DB::table('subscriptions')->where('id', 1)->update(['plan_id' => $plan->id, 'trial' => false, 'suspended' => false,
                    'starts_at' => $now->toDateTimeString(), 'expires_at' => $now->addDays($days)->toDateTimeString(), 'paid_amount' => 0, 'period_days' => $days]);
                self::log($admin, 'plan given', "{$plan->name} for {$days} days");
                break;
            case 'extend':
                $days = Input::integer($d->raw('days'), 'Days', -3650, 3650);
                $end = CarbonImmutable::parse($st['expires_at'])->addDays($days);
                DB::table('subscriptions')->where('id', 1)->update(['expires_at' => $end->toDateTimeString()]);
                self::log($admin, 'end date changed', sprintf('%+d days, now ends %s', $days, $end->format('j M Y')));
                break;
            case 'suspend':
            case 'resume':
                $on = $d->raw('action') === 'suspend';
                DB::table('subscriptions')->where('id', 1)->update(['suspended' => $on]);
                self::log($admin, $on ? 'shop put on hold' : 'shop resumed', $d->text('note'));
                break;
            default:
                throw new PosError('Invalid data');
        }

        return SubscriptionService::state();
    }

    // ---------- plans and coupons ----------

    public static function plans(): array
    {
        $on = (int) DB::table('subscriptions')->where('id', 1)->value('plan_id');

        return ['plans' => DB::table('plans')->orderBy('level')->orderBy('price')->get()->map(SubscriptionService::presentPlan(...))->all(),
            'features' => Features::list(), 'always' => Features::ALWAYS, 'current' => $on];
    }

    public static function savePlan(Admin $admin, array $data, int $id = 0): array
    {
        $d = Input::of($data);
        $features = array_values(array_intersect(array_keys(Features::ALL), array_filter($d->list('features'), 'is_string')));
        $vals = [
            'name' => $d->text('name', 'Plan name', true, 30), 'tagline' => $d->text('tagline', limit: 80),
            'price' => $d->paise('price', 'Price'), 'period_days' => Input::integer($d->raw('period_days'), 'Valid for (days)', 1, 3650),
            'features' => json_encode($features),
            'max_users' => Input::integer($d->raw('max_users'), 'Users', 0, 10_000),
            'max_items' => Input::integer($d->raw('max_items'), 'Items', 0, 10_000_000),
            'max_counters' => Input::integer($d->raw('max_counters'), 'Counters', 0, 1000),
            'level' => Input::integer($d->raw('level', 1), 'Level', 1, 100),
            'popular' => (bool) $d->raw('popular'), 'active' => (bool) $d->raw('active', true),
        ];
        if ($id) {
            Core::one(DB::table('plans')->where('id', $id)->lockForUpdate()->first(), 'Plan not found');
            DB::table('plans')->where('id', $id)->update($vals);
        } else {
            $code = trim(preg_replace('/[^a-z0-9]+/', '-', mb_strtolower($vals['name'])), '-') ?: 'plan';
            $code = substr($code, 0, 14);
            if (DB::table('plans')->where('code', $code)->exists()) {
                $code .= '-'.bin2hex(random_bytes(2));
            }
            $id = DB::table('plans')->insertGetId($vals + ['code' => $code]);
        }
        if ($vals['popular']) {
            DB::table('plans')->where('id', '<>', $id)->update(['popular' => false]);
        }
        self::log($admin, 'plan saved', "{$vals['name']}: ".Pos::rupees($vals['price'])." for {$vals['period_days']} days, ".count($features).' features');

        return ['id' => $id];
    }

    public static function coupons(): array
    {
        return DB::table('coupons')->orderByDesc('id')->get()->map(function ($c) {
            $c = (array) $c;
            foreach (['id', 'percent', 'flat', 'max_uses', 'used'] as $k) {
                $c[$k] = (int) $c[$k];
            }
            $c['active'] = (bool) $c['active'];

            return $c;
        })->all();
    }

    public static function saveCoupon(Admin $admin, array $data, int $id = 0): array
    {
        $d = Input::of($data);
        $vals = ['percent' => Input::integer($d->raw('percent'), 'Percent off', 0, 100), 'flat' => $d->paise('flat', 'Amount off'),
            'max_uses' => Input::integer($d->raw('max_uses'), 'Uses', 0, 1_000_000), 'valid_to' => $d->date('valid_to', 'Valid till'),
            'active' => (bool) $d->raw('active', true)];
        if ((bool) $vals['percent'] === (bool) $vals['flat']) {
            throw new PosError('Give either a percent or an amount off');
        }
        if ($id) {
            $code = Core::one(DB::table('coupons')->where('id', $id)->lockForUpdate()->first(), 'Coupon not found')->code;
            DB::table('coupons')->where('id', $id)->update($vals);
        } else {
            $code = mb_strtoupper($d->text('code', 'Coupon code', true, 20));
            if (! preg_match('/^[A-Z0-9]{3,20}$/', $code)) {
                throw new PosError('A coupon code has 3 to 20 letters and digits');
            }
            if (DB::table('coupons')->where('code', $code)->exists()) {
                throw new PosError('This coupon code already exists');
            }
            $id = DB::table('coupons')->insertGetId($vals + ['code' => $code]);
        }
        self::log($admin, 'coupon saved', $code.': '.($vals['percent'] ? "{$vals['percent']}%" : Pos::rupees($vals['flat'])).' off'.($vals['active'] ? '' : ', off'));

        return ['id' => $id];
    }

    // ---------- payment details and alerts ----------

    public static function saveSettings(Admin $admin, array $data): array
    {
        $old = SubscriptionService::platform();
        $changed = [];
        foreach ($old as $k => $was) {
            if (! array_key_exists($k, $data)) {
                continue;
            }
            $v = match ($k) {
                'qr_image' => self::qrImage($data[$k]),
                'vendor_gstin' => Input::gstin($data[$k]),
                'grace_days' => (string) Input::integer($data[$k], 'Grace days', 0, 60),
                'trial_days' => (string) Input::integer($data[$k], 'Trial days', 0, 90),
                'gst_bp' => (string) Input::integer($data[$k], 'GST', 0, 4000),
                'push_url' => self::pushUrl(Input::cleanText($data[$k], 'Phone alert link', false, 300)),
                default => Input::cleanText($data[$k], $k, false, 200),
            };
            if ($k === 'upi_id' && $v !== '' && ! preg_match('/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/', $v)) {
                throw new PosError('A UPI ID looks like name@bank');
            }
            if (in_array($k, ['phone', 'whatsapp'], true)) {
                $v = preg_replace('/[\s()-]/', '', $v);
                if ($v !== '' && ! preg_match('/^\+?\d{10,14}$/', $v)) {
                    throw new PosError(($k === 'phone' ? 'Phone' : 'WhatsApp').': enter 10 digits, or + and the country code');
                }
            }
            if ($v !== $was) {
                $changed[] = $k;
                DB::table('platform_settings')->updateOrInsert(['key' => $k], ['value' => $v]);
            }
        }
        if ($changed) {
            self::log($admin, 'payment setup changed', implode(', ', array_map(
                fn ($k) => $k === 'upi_id' ? "UPI ID {$old['upi_id']} to {$data['upi_id']}" : $k, $changed)));
        }

        return SubscriptionService::platform();
    }

    /** A real PNG, JPEG or WebP up to 400 KB, kept as a data: URL. */
    private static function qrImage(mixed $v): string
    {
        $v = is_string($v) ? $v : '';
        if ($v === '') {
            return '';
        }
        if (! preg_match('#^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$#', $v, $m)) {
            throw new PosError('The QR image must be a PNG, JPEG or WebP picture');
        }
        $raw = base64_decode($m[2], true);
        if ($raw === false || strlen($raw) > 400_000) {
            throw new PosError('The QR image is too big (400 KB at most)');
        }
        $info = @getimagesizefromstring($raw);
        if (! $info || $info['mime'] !== 'image/'.$m[1]) {
            throw new PosError('This file is not a picture');
        }

        return $v;
    }

    /** Only https to a public address: this server must not be made to call machines on the shop's network. */
    private static function pushUrl(string $url): string
    {
        if ($url !== '') {
            self::publicIp($url);
        }

        return $url;
    }

    private static function publicIp(string $url): string
    {
        $u = parse_url($url);
        if (! is_array($u) || ($u['scheme'] ?? '') !== 'https' || empty($u['host']) || isset($u['user'])) {
            throw new PosError('The phone alert link must start with https://');
        }
        $ip = gethostbyname($u['host']);
        if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            throw new PosError('The phone alert link could not be found. Check the address and the internet connection.');
        }
        if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
            throw new PosError('The phone alert link must be a public internet address');
        }

        return $ip;
    }

    /** Alert for the console, and on the phone when a link is set. The phone message goes out after the reply, so it never delays or breaks a payment. */
    public static function notify(string $title, string $body, ?int $orderId = null): void
    {
        DB::table('admin_notifications')->insert(['ts' => Pos::now(), 'title' => mb_substr($title, 0, 80), 'body' => mb_substr($body, 0, 300), 'order_id' => $orderId]);
        $url = SubscriptionService::platform()['push_url'];
        if ($url !== '') {
            DB::afterCommit(fn () => app()->terminating(fn () => self::push($url, $title, $body)));
        }
    }

    /** ntfy.sh format: the message is the body, the title a header. */
    public static function push(string $url, string $title, string $body): bool
    {
        try {
            $ip = self::publicIp($url);
            $u = parse_url($url);

            return Http::timeout(6)->withoutRedirecting()
                ->withOptions(['curl' => [CURLOPT_RESOLVE => ["{$u['host']}:".($u['port'] ?? 443).":{$ip}"]]])
                ->withHeaders(['Title' => preg_replace('/[^\x20-\x7e]/', '', $title), 'Priority' => 'high'])
                ->withBody($body, 'text/plain')->post($url)->successful();
        } catch (Throwable) {
            return false;
        }
    }

    public static function testPush(): array
    {
        $url = SubscriptionService::platform()['push_url'];
        if ($url === '') {
            throw new PosError('Save the phone alert link first');
        }
        if (! self::push($url, 'Kirana POS test', 'Phone alerts are working.')) {
            throw new PosError('The test alert could not be sent. Check the link and the internet connection.');
        }

        return ['ok' => true];
    }

    public static function notifications(): array
    {
        return DB::table('admin_notifications')->orderByDesc('id')->limit(100)->get(['id', 'ts', 'title', 'body', 'order_id', 'read_at'])->map(fn ($r) => (array) $r)->all();
    }

    public static function markRead(): array
    {
        DB::table('admin_notifications')->whereNull('read_at')->update(['read_at' => Pos::now()]);

        return ['ok' => true];
    }

    public static function logs(): array
    {
        return DB::table('admin_logs')->orderByDesc('id')->limit(300)->get()->map(fn ($r) => (array) $r)->all();
    }

    // ---------- the shop's logins ----------

    public static function shopUsers(): array
    {
        return DB::table('users')->orderByDesc('role')->orderBy('id')->get(['id', 'name', 'email', 'role', 'active'])
            ->map(fn ($u) => ['id' => (int) $u->id, 'name' => $u->name, 'email' => $u->email ?? '', 'role' => $u->role, 'active' => (bool) $u->active])->all();
    }

    /** Email, password and access of an owner or cashier. A change signs that person out everywhere. */
    public static function saveShopUser(Admin $admin, int $id, array $data): array
    {
        $d = Input::of($data);
        $u = User::query()->lockForUpdate()->find($id) ?? throw PosError::notFound('User not found');
        $changed = [];
        if (array_key_exists('email', $data)) {
            $email = $d->has('email') ? self::email($d->raw('email')) : null;
            if ($email !== $u->email) {
                if ($email && User::query()->where('id', '<>', $id)->where(fn ($q) => $q->where('email', $email)->orWhere('name', $email))->exists()) {
                    throw new PosError('This email is used by another user');
                }
                $u->email = $email;
                $changed[] = 'email';
            }
        }
        if ($d->has('password')) {
            $u->pin_hash = Hash::make(AdminService::checkPin($d->raw('password')));
            $changed[] = 'password';
        }
        if (array_key_exists('active', $data) && (bool) $data['active'] !== $u->active) {
            if (! $data['active'] && $u->isOwner() && User::query()->where('role', 'owner')->where('active', true)->count() <= 1) {
                throw new PosError('The shop needs at least one owner who can log in. To stop the shop, put its subscription on hold.');
            }
            if ($data['active']) {
                SubscriptionService::needRoom('users');
            }
            $u->active = (bool) $data['active'];
            $changed[] = $u->active ? 'login on' : 'login off';
        }
        if ($changed) {
            $u->save();
            $u->tokens()->delete();
            self::log($admin, 'shop login changed', "{$u->name}: ".implode(', ', $changed));
            Core::audit($u->id, 'login changed by provider', "{$u->name}: ".implode(', ', $changed));
        }

        return ['ok' => true, 'changed' => $changed];
    }
}
