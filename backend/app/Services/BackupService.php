<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Plain SQL backups written by PHP (no mysqldump needed). One statement per line, so a file
 * can be restored with `php artisan pos:restore` or with the mysql client.
 */
final class BackupService
{
    private const SKIP_DATA = ['personal_access_tokens', 'cache', 'cache_locks', 'sessions'];

    /** The provider's own tables: never in a file the shop can download, and a restore leaves them as they are. */
    private const PLATFORM = ['admins', 'admin_logs', 'admin_notifications', 'platform_settings', 'plans', 'subscriptions', 'coupons', 'subscription_orders'];

    public static function dir(): string
    {
        $dir = config('pos.backup_dir') ?: storage_path('app/backups');
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }

        return $dir;
    }

    public static function create(string $tag = 'auto', bool $platform = false): string
    {
        $path = self::dir().DIRECTORY_SEPARATOR.'pos-'.now()->format('Ymd-His').'-'.preg_replace('/\W/', '', $tag).'.sql';
        $tmp = $path.'.part';
        $f = fopen($tmp, 'wb');
        $pdo = DB::connection()->getPdo();
        fwrite($f, '-- Kirana POS backup '.now()->toDateTimeString()."\n");
        fwrite($f, "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n");
        $tables = array_map(fn ($r) => array_values((array) $r)[0], DB::select("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'"));
        if (! $platform) {
            $tables = array_values(array_diff($tables, self::PLATFORM));
        }
        // one consistent snapshot of every table
        DB::transaction(function () use ($tables, $f, $pdo) {
            foreach ($tables as $table) {
                $create = array_values((array) DB::selectOne("SHOW CREATE TABLE `{$table}`"))[1];
                fwrite($f, "DROP TABLE IF EXISTS `{$table}`;\n".str_replace("\n", ' ', $create).";\n");
                if (in_array($table, self::SKIP_DATA, true)) {
                    continue;
                }
                $batch = [];
                $cols = null;
                foreach (DB::table($table)->orderByRaw('1')->cursor() as $row) {
                    $row = (array) $row;
                    $cols ??= '`'.implode('`,`', array_keys($row)).'`';
                    $batch[] = '('.implode(',', array_map(fn ($v) => match (true) {
                        $v === null => 'NULL',
                        is_int($v), is_float($v) => (string) $v,
                        default => $pdo->quote((string) $v),
                    }, $row)).')';
                    if (count($batch) === 200) {
                        fwrite($f, "INSERT INTO `{$table}` ({$cols}) VALUES ".implode(',', $batch).";\n");
                        $batch = [];
                    }
                }
                if ($batch) {
                    fwrite($f, "INSERT INTO `{$table}` ({$cols}) VALUES ".implode(',', $batch).";\n");
                }
            }
        });
        fwrite($f, "SET FOREIGN_KEY_CHECKS=1;\n-- end\n");
        fclose($f);
        rename($tmp, $path);
        self::prune();

        return $path;
    }

    /** Keep the newest 60 backups. */
    private static function prune(): void
    {
        $files = glob(self::dir().DIRECTORY_SEPARATOR.'pos-*.sql') ?: [];
        sort($files);
        foreach (array_slice($files, 0, max(0, count($files) - 60)) as $old) {
            @unlink($old);
        }
    }

    /** Replace the whole database with a backup file. */
    public static function restore(string $path): int
    {
        $lines = 0;
        $f = fopen($path, 'rb');
        $first = fgets($f);
        if (! str_starts_with((string) $first, '-- Kirana POS backup')) {
            throw new \RuntimeException('This is not a Kirana POS backup file');
        }
        while (($line = fgets($f)) !== false) {
            $line = rtrim($line, "\r\n");
            if ($line === '' || str_starts_with($line, '--')) {
                continue;
            }
            DB::unprepared($line);
            $lines++;
        }
        fclose($f);

        return $lines;
    }
}
