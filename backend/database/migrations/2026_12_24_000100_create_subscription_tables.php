<?php

use App\Services\SubscriptionService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Subscriptions and the provider's admin console. Every step checks first, because restoring an older
 * shop backup brings back an older `migrations` table while these tables are left alone (BackupService).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('users', 'email')) {
            Schema::table('users', function (Blueprint $t) {
                $t->string('email', 120)->nullable()->unique()->after('name');
            });
        }
        $this->create('admins', function (Blueprint $t) {
            $t->id();
            $t->string('name', 40);
            $t->string('email', 120)->unique();
            $t->string('password');
            $t->timestamps();
        });
        $this->create('platform_settings', function (Blueprint $t) {
            $t->string('key', 50)->primary();
            $t->mediumText('value');
        });
        $this->create('plans', function (Blueprint $t) {
            $t->id();
            $t->string('code', 20)->unique();
            $t->string('name', 30);
            $t->string('tagline', 80)->default('');
            $t->bigInteger('price'); // paise, GST included
            $t->unsignedInteger('period_days');
            $t->json('features');
            $t->unsignedInteger('max_users')->default(0); // 0 = no limit
            $t->unsignedInteger('max_items')->default(0);
            $t->unsignedInteger('max_counters')->default(0);
            $t->unsignedInteger('level')->default(1); // a higher plan has a bigger number
            $t->boolean('popular')->default(false);
            $t->boolean('active')->default(true);
        });
        $this->create('subscriptions', function (Blueprint $t) {
            $t->id(); // one shop per installation: always row 1
            $t->foreignId('plan_id')->constrained('plans');
            $t->boolean('trial')->default(true);
            $t->boolean('suspended')->default(false);
            $t->dateTime('starts_at');
            $t->dateTime('expires_at');
            $t->bigInteger('paid_amount')->default(0);
            $t->unsignedInteger('period_days')->default(0);
        });
        $this->create('coupons', function (Blueprint $t) {
            $t->id();
            $t->string('code', 20)->unique();
            $t->unsignedTinyInteger('percent')->default(0);
            $t->bigInteger('flat')->default(0);
            $t->unsignedInteger('max_uses')->default(0);
            $t->unsignedInteger('used')->default(0);
            $t->date('valid_to')->nullable();
            $t->boolean('active')->default(true);
        });
        $this->create('subscription_orders', function (Blueprint $t) {
            $t->id();
            $t->string('order_no', 20)->unique();
            $t->string('invoice_no', 20)->nullable()->unique();
            $t->foreignId('plan_id')->constrained('plans');
            $t->string('plan_name', 30);
            $t->unsignedInteger('period_days');
            $t->bigInteger('price');
            $t->bigInteger('credit')->default(0);
            $t->bigInteger('discount')->default(0);
            $t->foreignId('coupon_id')->nullable()->constrained('coupons');
            $t->string('coupon_code', 20)->default('');
            $t->bigInteger('amount');
            $t->unsignedInteger('gst_bp')->default(0); // fixed when approved, for the invoice
            $t->string('status', 10)->index(); // created | submitted | approved | rejected | cancelled
            $t->string('utr', 12)->default('');
            $t->string('utr_lock', 12)->nullable()->unique(); // cleared on rejection, so a UTR counts once
            $t->string('note', 200)->default('');
            $t->string('reason', 200)->default('');
            // no foreign key: orders outlive a restore of the shop's own tables
            $t->unsignedBigInteger('user_id');
            $t->string('user_name', 30);
            $t->dateTime('created_at');
            $t->dateTime('submitted_at')->nullable();
            $t->dateTime('decided_at')->nullable();
            $t->string('decided_by', 120)->default('');
        });
        $this->create('admin_notifications', function (Blueprint $t) {
            $t->id();
            $t->dateTime('ts');
            $t->string('title', 80);
            $t->string('body', 300);
            $t->unsignedBigInteger('order_id')->nullable();
            $t->dateTime('read_at')->nullable();
        });
        $this->create('admin_logs', function (Blueprint $t) {
            $t->id();
            $t->dateTime('ts');
            $t->string('admin', 120);
            $t->string('action', 60);
            $t->string('detail', 300)->default('');
        });
        SubscriptionService::ensureDefaults();
    }

    private function create(string $table, Closure $define): void
    {
        if (! Schema::hasTable($table)) {
            Schema::create($table, $define);
        }
    }

    public function down(): void
    {
        foreach (['admin_logs', 'admin_notifications', 'subscription_orders', 'coupons', 'subscriptions', 'plans',
            'platform_settings', 'admins'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('email'));
    }
};
