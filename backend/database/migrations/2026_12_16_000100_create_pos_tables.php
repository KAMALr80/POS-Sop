<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Schema ported from db.py. Money is BIGINT paise, quantity is BIGINT thousandths,
 * GST rate is DECIMAL(5,2) percent. Times are shop-local DATETIME, as in version 1.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('settings', function (Blueprint $t) {
            $t->string('key', 50)->primary();
            $t->text('value');
        });

        // Consecutive document numbers per series and financial year (invoice, credit note).
        Schema::create('doc_counters', function (Blueprint $t) {
            $t->string('series', 10);
            $t->char('fy', 4);
            $t->unsignedBigInteger('last_no');
            $t->primary(['series', 'fy']);
        });

        Schema::create('items', function (Blueprint $t) {
            $t->id();
            $t->string('name', 200);
            $t->string('barcode', 60)->nullable()->unique();
            $t->string('unit', 10)->default('pcs');
            $t->string('hsn', 8)->default('');
            $t->decimal('gst_rate', 5, 2)->default(0);
            $t->bigInteger('mrp')->default(0);
            $t->bigInteger('price');
            $t->bigInteger('cost')->default(0);
            $t->bigInteger('stock')->default(0);
            $t->bigInteger('min_stock')->default(0);
            $t->string('category', 40)->default('');
            $t->string('brand', 40)->default('');
            $t->bigInteger('offer_price')->default(0);
            $t->date('offer_from')->nullable();
            $t->date('offer_to')->nullable();
            $t->bigInteger('bulk_qty')->default(0);
            $t->bigInteger('bulk_price')->default(0);
            $t->boolean('active')->default(true);
            $t->index(['active', 'name']);
        });

        Schema::create('customers', function (Blueprint $t) {
            $t->id();
            $t->string('name', 200);
            $t->string('phone', 15)->default('');
            $t->string('gstin', 15)->default('');
            $t->string('address', 200)->default('');
            $t->bigInteger('credit_limit')->default(0);
            $t->index('name');
        });

        Schema::create('suppliers', function (Blueprint $t) {
            $t->id();
            $t->string('name', 200);
            $t->string('phone', 15)->default('');
            $t->string('gstin', 15)->default('');
            $t->string('address', 200)->default('');
        });

        // + means the customer owes the shop
        Schema::create('customer_ledger', function (Blueprint $t) {
            $t->id();
            $t->foreignId('customer_id')->constrained('customers');
            $t->dateTime('ts');
            $t->string('kind', 20); // opening | bill | payment | return
            $t->bigInteger('amount');
            $t->string('mode', 10)->default('');
            $t->string('note', 200)->default('');
            $t->foreignId('user_id')->constrained('users');
            $t->index(['customer_id', 'id']);
            $t->index(['kind', 'ts']);
        });

        // + means the shop owes the supplier
        Schema::create('supplier_ledger', function (Blueprint $t) {
            $t->id();
            $t->foreignId('supplier_id')->constrained('suppliers');
            $t->dateTime('ts');
            $t->string('kind', 20); // opening | purchase | payment | cancel
            $t->bigInteger('amount');
            $t->string('mode', 10)->default('');
            $t->string('note', 200)->default('');
            $t->foreignId('user_id')->constrained('users');
            $t->index(['supplier_id', 'id']);
            $t->index(['kind', 'ts']);
        });

        Schema::create('sales', function (Blueprint $t) {
            $t->id();
            $t->string('invoice_no', 20)->unique();
            $t->string('request_id', 64)->unique(); // idempotency key sent by the counter
            $t->char('req_hash', 64);
            $t->dateTime('ts')->index();
            $t->foreignId('user_id')->constrained('users');
            $t->string('counter', 20);
            $t->string('scheme', 15);
            $t->foreignId('customer_id')->nullable()->constrained('customers');
            $t->string('cust_name', 200)->default('');
            $t->string('cust_gstin', 15)->default('');
            $t->bigInteger('subtotal');
            $t->bigInteger('discount');
            $t->bigInteger('roundoff');
            $t->bigInteger('total');
            $t->bigInteger('taxable');
            $t->bigInteger('cgst');
            $t->bigInteger('sgst');
            $t->bigInteger('cash');
            $t->bigInteger('upi');
            $t->bigInteger('card');
            $t->bigInteger('credit');
            $t->integer('points_earned')->default(0);
            $t->integer('points_redeemed')->default(0);
            $t->string('pay_ref', 40)->default('');
        });

        Schema::create('sale_lines', function (Blueprint $t) {
            $t->id();
            $t->foreignId('sale_id')->constrained('sales');
            $t->foreignId('item_id')->constrained('items');
            $t->string('name', 200);
            $t->string('hsn', 8);
            $t->string('unit', 10);
            $t->bigInteger('qty');
            $t->bigInteger('price');
            $t->bigInteger('mrp');
            $t->bigInteger('amount');
            $t->decimal('gst_rate', 5, 2);
            $t->bigInteger('taxable');
            $t->bigInteger('cgst');
            $t->bigInteger('sgst');
            $t->bigInteger('cost');
            $t->index('item_id');
        });

        Schema::create('sale_returns', function (Blueprint $t) {
            $t->id();
            $t->string('note_no', 20)->unique();
            $t->foreignId('sale_id')->constrained('sales');
            $t->dateTime('ts')->index();
            $t->foreignId('user_id')->constrained('users');
            $t->string('reason', 200)->default('');
            $t->bigInteger('total');
            $t->bigInteger('taxable');
            $t->bigInteger('cgst');
            $t->bigInteger('sgst');
            $t->bigInteger('cash');
            $t->bigInteger('upi');
            $t->bigInteger('credit');
        });

        Schema::create('return_lines', function (Blueprint $t) {
            $t->id();
            $t->foreignId('return_id')->constrained('sale_returns');
            $t->foreignId('sale_line_id')->constrained('sale_lines');
            $t->bigInteger('qty');
            $t->bigInteger('amount');
            $t->bigInteger('taxable');
            $t->bigInteger('cgst');
            $t->bigInteger('sgst');
            $t->bigInteger('cost');
        });

        Schema::create('purchases', function (Blueprint $t) {
            $t->id();
            $t->foreignId('supplier_id')->constrained('suppliers');
            $t->string('bill_no', 40)->default('');
            $t->dateTime('ts')->index();
            $t->foreignId('user_id')->constrained('users');
            $t->bigInteger('total');
            $t->bigInteger('paid');
            $t->string('mode', 10)->default('');
            $t->boolean('cancelled')->default(false);
            $t->index(['supplier_id', 'bill_no']);
        });

        Schema::create('purchase_lines', function (Blueprint $t) {
            $t->id();
            $t->foreignId('purchase_id')->constrained('purchases');
            $t->foreignId('item_id')->constrained('items');
            $t->bigInteger('qty');
            $t->bigInteger('cost');
            $t->bigInteger('amount');
            $t->decimal('gst_rate', 5, 2)->default(0);
            $t->date('expiry')->nullable();
            $t->boolean('cleared')->default(false);
            $t->index(['expiry', 'cleared']);
        });

        Schema::create('stock_moves', function (Blueprint $t) {
            $t->id();
            $t->foreignId('item_id')->constrained('items');
            $t->dateTime('ts');
            $t->bigInteger('qty');
            $t->string('reason', 220);
            $t->string('ref', 60)->default('');
            $t->foreignId('user_id')->constrained('users');
            $t->index(['item_id', 'id']);
        });

        Schema::create('held_bills', function (Blueprint $t) {
            $t->id();
            $t->dateTime('ts');
            $t->string('label', 200);
            $t->mediumText('data');
        });

        Schema::create('shifts', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained('users');
            $t->dateTime('opened');
            $t->bigInteger('opening');
            $t->dateTime('closed')->nullable();
            $t->bigInteger('expected')->nullable();
            $t->bigInteger('counted')->nullable();
            $t->string('note', 200)->default('');
            $t->index(['user_id', 'closed']);
        });

        Schema::create('expenses', function (Blueprint $t) {
            $t->id();
            $t->dateTime('ts')->index();
            $t->string('category', 20);
            $t->bigInteger('amount');
            $t->string('mode', 10);
            $t->string('note', 200)->default('');
            $t->foreignId('user_id')->constrained('users');
            $t->boolean('deleted')->default(false);
        });

        Schema::create('audit_logs', function (Blueprint $t) {
            $t->id();
            $t->dateTime('ts');
            $t->foreignId('user_id')->constrained('users');
            $t->string('action', 60);
            $t->string('detail', 300);
        });

        Schema::create('loyalty_points', function (Blueprint $t) {
            $t->id();
            $t->foreignId('customer_id')->constrained('customers');
            $t->dateTime('ts');
            $t->integer('points');
            $t->string('ref', 60);
            // the bill these points belong to, and why: earn | redeem | return | restore
            $t->foreignId('sale_id')->nullable()->constrained('sales');
            $t->string('kind', 10)->default('');
            $t->index(['customer_id']);
            $t->index(['sale_id', 'kind']);
        });
    }

    public function down(): void
    {
        foreach (['loyalty_points', 'audit_logs', 'expenses', 'shifts', 'held_bills', 'stock_moves', 'purchase_lines',
            'purchases', 'return_lines', 'sale_returns', 'sale_lines', 'sales', 'supplier_ledger', 'customer_ledger',
            'suppliers', 'customers', 'items', 'doc_counters', 'settings'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
