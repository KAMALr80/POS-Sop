<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->id();
            $table->string('name', 30)->unique(); // utf8mb4_unicode_ci: unique regardless of case, like COLLATE NOCASE
            $table->enum('role', ['owner', 'cashier']);
            // bcrypt; users imported from v1 keep "pbkdf2_sha256$<rounds>$<salt>$<hash>" until their next login
            $table->string('pin_hash');
            $table->boolean('active')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('users');
    }
};
