<?php

use App\Models\Admin;
use App\Services\BackupService;
use App\Services\PlatformService;
use App\Support\PosError;
use App\Support\SetupCode;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schedule;

Artisan::command('pos:setup-code', function () {
    if (DB::table('users')->exists()) {
        $this->info('Setup is already done. Log in with the owner account.');

        return;
    }
    $this->line('First-time setup code: <fg=green;options=bold>'.SetupCode::get().'</>');
    $this->line('Enter it on the setup screen when setting up from a device other than the server computer.');
})->purpose('Show the one-time code for first-time setup');

Artisan::command('pos:admin {email} {--name=Admin}', function (string $email) {
    $password = (string) $this->secret('New password for the admin console (at least 8 characters)');
    try {
        $email = PlatformService::email($email);
        PlatformService::password($password);
    } catch (PosError $e) {
        $this->error($e->getMessage());

        return 1;
    }
    $admin = Admin::query()->firstOrNew(['email' => $email], ['name' => (string) $this->option('name')]);
    $admin->password = Hash::make($password);
    $admin->save();
    $admin->tokens()->delete();
    PlatformService::log($admin, 'password set on the server');
    $this->info("Sign in at /admin with {$email}.");

    return 0;
})->purpose('Create an admin-console account, or set a new password for a forgotten one');

Artisan::command('pos:backup', function () {
    $this->info('Backup written: '.BackupService::create('full', true));
})->purpose('Write a full SQL backup now, with the subscription and admin tables (kept in storage/app/backups, newest 60)');

Artisan::command('pos:restore {file} {--force}', function (string $file) {
    if (! is_file($file)) {
        $this->error("File not found: {$file}");

        return 1;
    }
    if (! $this->option('force') && ! $this->confirm('This REPLACES every table with the backup. Stop all counters first. Continue?')) {
        return 1;
    }
    $before = BackupService::create('before-restore', true);
    $this->line("Current data saved first: {$before}");
    $this->info('Restored '.BackupService::restore($file).' statements.');
    Artisan::call('migrate', ['--force' => true]); // a backup from an older version

    return 0;
})->purpose('Replace the database with a backup file');

// Daily backup. Needs `php artisan schedule:work` running (docker-compose and windows\start.bat do this).
Schedule::call(fn () => BackupService::create('auto'))->dailyAt('13:00')->name('pos-daily-backup')->withoutOverlapping();
Schedule::call(fn () => BackupService::create('full', true))->dailyAt('22:30')->name('pos-night-backup')->withoutOverlapping();
