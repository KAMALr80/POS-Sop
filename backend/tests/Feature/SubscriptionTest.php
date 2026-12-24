<?php

namespace Tests\Feature;

use App\Models\Admin;
use App\Services\BackupService;
use App\Services\PlatformService;
use App\Support\Features;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Plans, paying by UPI with approval by the provider, feature locks, and the admin console. */
class SubscriptionTest extends TestCase
{
    use RefreshDatabase;

    private const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    private function admin(): string
    {
        return $this->post_('admin/setup', ['name' => 'Boss', 'email' => 'Boss@Example.com', 'password' => 'long-password'], null)['token'];
    }

    private function plan(string $code): int
    {
        return (int) DB::table('plans')->where('code', $code)->value('id');
    }

    /** Put the shop on a plan directly. */
    private function on(string $code, string $expires = '+30 days', bool $trial = false): void
    {
        DB::table('subscriptions')->update(['plan_id' => $this->plan($code), 'trial' => $trial, 'suspended' => false,
            'expires_at' => date('Y-m-d H:i:s', strtotime($expires))]);
    }

    private function buy(string $T, string $code, string $utr, array $more = []): array
    {
        $o = $this->post_('subscription/checkout', ['plan_id' => $this->plan($code)] + $more, $T);

        return $this->post_("subscription/orders/{$o['id']}/paid", ['utr' => $utr], $T);
    }

    private function sale(string $T, int $item, string $rid, int $status = 200, array $more = []): array
    {
        return $this->post_('sales', $more + ['request_id' => $rid, 'lines' => [['item_id' => $item, 'qty' => 1000, 'price' => 1000]], 'cash' => 1000], $T, $status);
    }

    public function test_choose_plan_pay_approve_and_features_switch_on(): void
    {
        $T = $this->owner();
        $A = $this->admin();
        $st = $this->get_('subscription', $T);
        $this->assertSame(['trial', 'Enterprise', 14], [$st['phase'], $st['plan_name'], $st['days_left']]);
        $this->assertFalse($this->get_('subscription/overview', $T)['can_pay']);
        $this->api('PUT', 'admin/settings', ['upi_id' => 'boss@okhdfc', 'payee' => 'Boss Soft', 'gst_bp' => 1800, 'vendor_name' => 'Boss Soft'], $A);

        $o = $this->post_('subscription/checkout', ['plan_id' => $this->plan('starter')], $T);
        $this->assertSame([99900, 'created'], [$o['amount'], $o['status']]);
        $this->assertSame('boss@okhdfc', $this->get_('subscription/overview', $T)['pay']['upi_id']);
        $this->post_("subscription/orders/{$o['id']}/paid", ['utr' => '12345'], $T, 400);
        $this->post_("subscription/orders/{$o['id']}/paid", ['utr' => '1234 5678 9012'], $T);
        $this->assertTrue($this->get_('subscription', $T)['waiting']);
        // nothing changes until the admin approves, and a second payment cannot be started
        $this->assertSame('trial', $this->get_('subscription', $T)['phase']);
        $this->post_('subscription/checkout', ['plan_id' => $this->plan('business')], $T, 409);

        $this->assertSame(1, $this->get_('admin/pulse', $A)['pending']);
        $this->assertSame('123456789012', $this->get_('admin/overview', $A)['pending'][0]['utr']);
        $this->assertStringContainsString('₹999.00', $this->get_('admin/notifications', $A)[0]['body']);
        $done = $this->post_("admin/payments/{$o['id']}/approve", [], $A);
        $this->assertMatchesRegularExpression('#^SUB\d{4}/000001$#', $done['invoice_no']);
        $this->post_("admin/payments/{$o['id']}/approve", [], $A, 409);

        $st = $this->get_('subscription', $T);
        $this->assertSame(['active', 'Starter', 90, false], [$st['phase'], $st['plan_name'], $st['days_left'], $st['waiting']]);
        $this->assertStringContainsString('Starter plan', $this->get_('suppliers', $T, 402)['error']);
        $this->get_('shift', $T);
        $inv = $this->get_("subscription/orders/{$o['id']}/invoice", $T);
        $this->assertSame([84662, 15238], [$inv['taxable'], $inv['gst']]);
        $ov = $this->get_('admin/overview', $A);
        $this->assertSame([99900, 99900, 0], [$ov['revenue_month'], $ov['revenue_total'], count($ov['pending'])]);
        $this->assertSame('payment approved', $this->get_('admin/logs', $A)[0]['action']);

        // an upgrade takes off what is left of the current plan and starts at once
        $q = $this->post_('subscription/quote', ['plan_id' => $this->plan('enterprise')], $T);
        $this->assertSame([99900, 1400100], [$q['credit'], $q['amount']]);
        $up = $this->buy($T, 'enterprise', '222222222222');
        $this->post_("admin/payments/{$up['id']}/approve", [], $A);
        $this->assertSame(365, $this->get_('subscription', $T)['days_left']);
        $this->assertSame(1500000, (int) DB::table('subscriptions')->value('paid_amount'));
        $this->get_('suppliers', $T);
        // no moving down while paid days are left; renewing adds to the end date
        $this->post_('subscription/checkout', ['plan_id' => $this->plan('starter')], $T, 400);
        $again = $this->buy($T, 'enterprise', '333333333333');
        $this->assertSame(1500000, $again['amount']);
        $this->post_("admin/payments/{$again['id']}/approve", [], $A);
        $this->assertSame(730, $this->get_('subscription', $T)['days_left']);
    }

    public function test_reject_and_utr_rules(): void
    {
        $T = $this->owner();
        $A = $this->admin();
        $o = $this->buy($T, 'business', '111111111111');
        $this->post_("subscription/orders/{$o['id']}/paid", ['utr' => '111111111112'], $T); // correct a typing mistake
        $this->post_("admin/payments/{$o['id']}/reject", [], $A, 400);
        $this->post_("admin/payments/{$o['id']}/reject", ['reason' => 'Money not received'], $A);
        $st = $this->get_('subscription', $T);
        $this->assertSame(['trial', 'Money not received'], [$st['phase'], $st['rejected']['reason']]);
        $this->post_("admin/payments/{$o['id']}/approve", [], $A, 409);
        // the same UTR may be sent again after a rejection, but never for two payments
        $o2 = $this->buy($T, 'business', '111111111112');
        $this->post_("admin/payments/{$o2['id']}/approve", [], $A);
        $o3 = $this->post_('subscription/checkout', ['plan_id' => $this->plan('business')], $T);
        $this->post_("subscription/orders/{$o3['id']}/paid", ['utr' => '111111111112'], $T, 400);
        // an unpaid checkout never reaches the admin
        $this->post_("admin/payments/{$o3['id']}/approve", [], $A, 409);
        $this->assertCount(2, $this->get_('admin/payments', $A));
    }

    public function test_coupons(): void
    {
        $T = $this->owner();
        $A = $this->admin();
        $this->post_('admin/coupons', ['code' => 'DIWALI', 'percent' => 10, 'flat' => 500], $A, 400);
        $this->post_('admin/coupons', ['code' => 'diwali', 'percent' => 10, 'max_uses' => 1], $A);
        $this->post_('admin/coupons', ['code' => 'OLD', 'flat' => 5000, 'valid_to' => '2020-01-01'], $A);
        $this->post_('admin/coupons', ['code' => 'FREE', 'percent' => 100], $A);
        $this->post_('subscription/quote', ['plan_id' => $this->plan('starter'), 'coupon' => 'OLD'], $T, 400);
        $o = $this->buy($T, 'starter', '444444444444', ['coupon' => 'Diwali']);
        $this->assertSame([9990, 89910], [$o['discount'], $o['amount']]);
        $this->post_("admin/payments/{$o['id']}/approve", [], $A);
        $this->post_('subscription/quote', ['plan_id' => $this->plan('starter'), 'coupon' => 'DIWALI'], $T, 400);
        // nothing to pay: no UTR needed, still approved by the admin
        $free = $this->buy($T, 'starter', '', ['coupon' => 'FREE']);
        $this->assertSame([0, 'submitted', ''], [$free['amount'], $free['status'], $free['utr']]);
    }

    public function test_every_feature_is_locked_on_the_server(): void
    {
        $T = $this->owner();
        $probes = [
            'register' => [['GET', 'shift'], ['POST', 'shift/open'], ['GET', 'expenses'], ['POST', 'expenses']],
            'reports' => [['GET', 'reports/summary']],
            'purchase' => [['GET', 'suppliers'], ['POST', 'suppliers'], ['GET', 'purchases'], ['POST', 'purchases'], ['POST', 'purchases/1/cancel'], ['POST', 'suppliers/1/payments']],
            'stocktake' => [['POST', 'stocktake']], 'reorder' => [['GET', 'reorder'], ['GET', 'expiring'], ['POST', 'expiring/1/clear']],
            'import' => [['POST', 'items/import']], 'analytics' => [['GET', 'reports/analytics'], ['GET', 'reports/daybook']], 'audit' => [['GET', 'audit']],
        ];
        // credit and loyalty are checked inside billing (next test); the customer screen is a page without server data
        $this->assertSame([], array_values(array_diff(array_keys(Features::ALL), array_keys($probes), ['credit', 'loyalty', 'display'])));
        DB::table('plans')->where('code', 'starter')->update(['features' => '[]']);
        $this->on('starter');
        foreach ($probes as $list) {
            foreach ($list as [$m, $uri]) {
                $this->api($m, $uri, $m === 'GET' ? null : [], $T, 402);
            }
        }
        $this->get_('dashboard', $T);
        $this->get_('items', $T);
    }

    public function test_limits_credit_and_offers_inside_a_small_plan(): void
    {
        $T = $this->owner();
        $offer = $this->post_('items', ['name' => 'Soap', 'price' => 1000, 'offer_price' => 900], $T)['id'];
        $cust = $this->post_('customers', ['name' => 'Ramesh'], $T)['id'];
        $this->api('PUT', 'settings', ['loyalty_per100' => '10'], $T);
        DB::table('plans')->where('code', 'starter')->update(['features' => '["register"]', 'max_items' => 2]);
        $this->on('starter');

        $this->assertSame(0, $this->get_('items', $T)[0]['offer_price']);
        $this->assertSame('0', $this->get_('settings', $T)['loyalty_per100']);
        $this->post_('items', ['name' => 'Tea', 'price' => 1000, 'bulk_price' => 900, 'bulk_qty' => 5000], $T, 402);
        $this->post_('items', ['name' => 'Tea', 'price' => 1000], $T);
        $this->assertStringContainsString('2 items', $this->post_('items', ['name' => 'Salt', 'price' => 1000], $T, 402)['error']);
        // editing keeps the offer that was set on the bigger plan, and it returns with the upgrade
        $this->api('PUT', "items/{$offer}", ['name' => 'Soap 100g', 'price' => 1000, 'offer_price' => 0], $T);

        $this->sale($T, $offer, 'c1', 200, ['customer_id' => $cust]);
        $this->assertSame(0, (int) DB::table('sales')->value('points_earned'));
        $this->sale($T, $offer, 'c2', 402, ['customer_id' => $cust, 'cash' => 0, 'credit' => 1000]);
        $this->sale($T, $offer, 'c3', 402, ['counter' => 'Counter 2']);
        $this->sale($T, $offer, 'c1', 200, ['customer_id' => $cust]); // a network retry is still the same bill

        $this->post_('users', ['name' => 'Raju', 'pin' => '5555'], $T);
        $this->post_('users', ['name' => 'Sita', 'pin' => '5555'], $T, 402);
        $raju = (int) DB::table('users')->where('name', 'Raju')->value('id');
        $this->api('PUT', "users/{$raju}", ['role' => 'cashier', 'active' => 0], $T);
        $this->post_('users', ['name' => 'Sita', 'pin' => '5555'], $T);
        $this->api('PUT', "users/{$raju}", ['role' => 'cashier', 'active' => 1], $T, 402); // no way round the limit

        $this->on('enterprise');
        $this->assertSame(900, collect($this->get_('items', $T))->firstWhere('id', $offer)['offer_price']);
        $this->sale($T, $offer, 'c4', 200, ['counter' => 'Counter 2']);
    }

    public function test_expiry_grace_then_view_only_and_renewal(): void
    {
        $T = $this->owner();
        $A = $this->admin();
        $item = $this->post_('items', ['name' => 'Soap', 'price' => 1000], $T)['id'];
        $this->post_('shift/open', ['opening' => 0], $T);
        $this->on('business', '-2 days');
        $st = $this->get_('subscription', $T);
        $this->assertSame(['grace', 5], [$st['phase'], $st['grace_left']]);
        $this->sale($T, $item, 'g1');
        $this->on('business', '-8 days');
        $this->assertSame('locked', $this->get_('subscription', $T)['phase']);
        $this->assertStringContainsString('view-only', $this->sale($T, $item, 'g2', 402)['error']);
        $this->api('PUT', 'settings', ['phone' => '1'], $T, 402);
        // data stays readable, the drawer can be closed, and the plan can be renewed
        $this->get_('items', $T);
        $this->get_('sales', $T);
        $this->post_('shift/close', ['counted' => 1000], $T);
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', "Bearer {$T}")->get('/api/backup')->assertOk();
        $o = $this->buy($T, 'starter', '555555555555'); // a smaller plan is fine once the old one is over
        $this->post_("admin/payments/{$o['id']}/approve", [], $A);
        $this->sale($T, $item, 'g3');

        $this->post_('admin/subscription', ['action' => 'suspend'], $A);
        $this->assertStringContainsString('on hold', $this->sale($T, $item, 'g4', 402)['error']);
        $this->post_('admin/subscription', ['action' => 'resume'], $A);
        $this->sale($T, $item, 'g5');
        $this->post_('admin/subscription', ['action' => 'grant', 'plan_id' => $this->plan('enterprise'), 'days' => 10], $A);
        $this->assertSame(15, $this->post_('admin/subscription', ['action' => 'extend', 'days' => 5], $A)['days_left']);
    }

    public function test_only_the_admin_changes_owner_logins(): void
    {
        $T = $this->owner();
        $id = (int) DB::table('users')->value('id');
        $this->api('PUT', "users/{$id}", ['role' => 'owner', 'active' => 1, 'pin' => '4321'], $T); // no provider yet
        $A = $this->admin();
        $this->api('PUT', "users/{$id}", ['role' => 'owner', 'active' => 1, 'pin' => '9999'], $T, 403);
        $this->post_('users', ['name' => 'Second owner', 'pin' => '9999', 'role' => 'owner'], $T, 403);
        $this->post_('users', ['name' => 'Raju', 'pin' => '5555', 'role' => 'cashier'], $T);
        $raju = (int) DB::table('users')->where('name', 'Raju')->value('id');
        $this->api('PUT', "users/{$raju}", ['role' => 'owner', 'active' => 1], $T, 403);
        $this->api('PUT', "users/{$raju}", ['role' => 'cashier', 'active' => 1, 'pin' => '6666'], $T); // cashiers stay with the owner

        $this->api('PUT', "admin/users/{$id}", ['email' => 'not-an-email'], $A, 400);
        $this->api('PUT', "admin/users/{$id}", ['active' => false], $A, 400);
        $this->api('PUT', "admin/users/{$id}", ['email' => 'Malik@Shop.in', 'password' => 'new-pass'], $A);
        $this->get_('items', $T, 401);
        $this->post_('login', ['name' => 'Malik', 'pin' => '4321'], null, 401);
        $T = $this->post_('login', ['name' => 'malik@shop.in', 'pin' => 'new-pass'], null)['token'];
        $this->post_('login', ['name' => 'Malik', 'pin' => 'new-pass'], null);
        $this->api('PUT', "admin/users/{$raju}", ['email' => 'malik@shop.in'], $A, 400);
        $this->assertSame('login changed by provider', $this->get_('audit', $T)[0]['action']);
    }

    public function test_admin_account(): void
    {
        $T = $this->owner();
        $this->post_('admin/setup', ['name' => 'x', 'email' => 'x@example.com', 'password' => 'short'], null, 400);
        $A = $this->admin();
        $this->post_('admin/setup', ['name' => 'x', 'email' => 'x@example.com', 'password' => 'long-password'], null, 403);
        $this->get_('items', $A, 401); // an admin login does not open the shop
        $B = $this->post_('admin/login', ['email' => 'BOSS@example.com', 'password' => 'long-password'], null)['token'];
        $this->api('PUT', 'admin/account', ['current' => 'wrong', 'password' => 'another-password'], $A, 403);
        $this->api('PUT', 'admin/account', ['current' => 'long-password', 'email' => 'root@example.com', 'password' => 'another-password'], $A);
        $this->get_('admin/pulse', $A);
        $this->get_('admin/pulse', $B, 401);
        $this->post_('admin/login', ['email' => 'boss@example.com', 'password' => 'long-password'], null, 401);
        $this->post_('admin/login', ['email' => 'root@example.com', 'password' => 'another-password'], null);
        for ($i = 0; $i < 8; $i++) {
            $this->post_('admin/login', ['email' => 'root@example.com', 'password' => 'nope'], null, 401);
        }
        $this->post_('admin/login', ['email' => 'root@example.com', 'password' => 'another-password'], null, 429);
        $this->artisan('pos:admin', ['email' => 'root@example.com'])
            ->expectsQuestion('New password for the admin console (at least 8 characters)', 'reset-password')->assertSuccessful();
        $this->assertTrue(password_verify('reset-password', Admin::query()->value('password')));
        $this->get_('admin/pulse', $A, 401);
    }

    public function test_admin_setup_only_on_the_server_computer(): void
    {
        $this->withServerVariables(['REMOTE_ADDR' => '192.168.1.50'])
            ->postJson('/api/admin/setup', ['name' => 'x', 'email' => 'x@example.com', 'password' => 'long-password'])->assertStatus(403);
    }

    public function test_payment_setup_checks_its_input(): void
    {
        $A = $this->admin();
        $put = fn (array $d, int $s = 200) => $this->api('PUT', 'admin/settings', $d, $A, $s);
        $put(['upi_id' => 'no spaces'], 400);
        $put(['qr_image' => 'data:image/png;base64,'.base64_encode('<script>')], 400);
        $put(['qr_image' => 'data:image/svg+xml;base64,PHN2Zz4='], 400);
        $this->assertSame(self::PNG, $put(['qr_image' => self::PNG])['qr_image']);
        foreach (['http://ntfy.sh/x', 'https://127.0.0.1/x', 'https://192.168.1.1/x', 'https://169.254.169.254/', 'file:///etc/passwd'] as $bad) {
            $put(['push_url' => $bad], 400);
            $this->assertFalse(PlatformService::push($bad, 't', 'b'));
        }
        $put(['phone' => 'abc'], 400);
        $this->assertSame('+919876543210', $put(['phone' => '+91 98765-43210'])['phone']);
    }

    public function test_plans_can_be_edited(): void
    {
        $T = $this->owner();
        $A = $this->admin();
        $plan = ['name' => 'Gold', 'price' => 250000, 'period_days' => 180, 'features' => ['purchase', 'nonsense'], 'level' => 2, 'popular' => true];
        $id = $this->post_('admin/plans', $plan, $A)['id'];
        $gold = collect($this->get_('subscription/overview', $T)['plans'])->firstWhere('id', $id);
        $this->assertSame(['purchase'], $gold['features']);
        $this->assertSame(1, DB::table('plans')->where('popular', true)->count());
        $this->api('PUT', "admin/plans/{$id}", ['active' => false] + $plan, $A);
        $this->post_('subscription/checkout', ['plan_id' => $id], $T, 404);
    }

    public function test_the_shop_backup_leaves_out_the_providers_data(): void
    {
        $this->owner();
        $this->admin();
        config(['pos.backup_dir' => $dir = sys_get_temp_dir().'/pos-bk-'.bin2hex(random_bytes(4))]);
        $shop = file_get_contents(BackupService::create('manual'));
        $full = file_get_contents(BackupService::create('full', true));
        array_map('unlink', glob("{$dir}/*"));
        rmdir($dir);
        $this->assertStringContainsString('`users`', $shop);
        foreach (['`admins`', '`subscriptions`', '`platform_settings`', 'boss@example.com'] as $secret) {
            $this->assertStringNotContainsString($secret, $shop);
            $this->assertStringContainsString($secret, $full);
        }
    }
}
