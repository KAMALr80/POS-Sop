<?php

use App\Services\BackupService;
use App\Support\SetupCode;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

Artisan::command('pos:setup-code', function () {
    if (DB::table('users')->exists()) {
        $this->info('Setup is already done. Log in with the owner account.');

        return;
    }
    $this->line('First-time setup code: <fg=green;options=bold>'.SetupCode::get().'</>');
    $this->line('Enter it on the setup screen when setting up from a device other than the server computer.');
})->purpose('Show the one-time code for first-time setup');

Artisan::command('pos:backup', function () {
    $this->info('Backup written: '.BackupService::create('manual'));
})->purpose('Write a full SQL backup now (kept in storage/app/backups, newest 60)');

Artisan::command('pos:restore {file} {--force}', function (string $file) {
    if (! is_file($file)) {
        $this->error("File not found: {$file}");

        return 1;
    }
    if (! $this->option('force') && ! $this->confirm('This REPLACES every table with the backup. Stop all counters first. Continue?')) {
        return 1;
    }
    $before = BackupService::create('before-restore');
    $this->line("Current data saved first: {$before}");
    $this->info('Restored '.BackupService::restore($file).' statements.');

    return 0;
})->purpose('Replace the database with a backup file');

// Daily backup. Needs `php artisan schedule:work` running (docker-compose and start-windows.bat do this).
Schedule::call(fn () => BackupService::create('auto'))->dailyAt('13:00')->name('pos-daily-backup')->withoutOverlapping();
Schedule::call(fn () => BackupService::create('auto'))->dailyAt('22:30')->name('pos-night-backup')->withoutOverlapping();
