<?php

namespace App\Support;

/** One-time code for first-time setup from a device that is not the server computer. */
final class SetupCode
{
    private static function path(): string
    {
        return storage_path('app/private/setup-code.txt');
    }

    /** The current code, created when first asked for. */
    public static function get(): string
    {
        $path = self::path();
        if (! is_file($path)) {
            @mkdir(dirname($path), 0700, true);
            file_put_contents($path, (string) random_int(100000, 999999));
        }

        return trim((string) file_get_contents($path));
    }

    public static function check(string $code): bool
    {
        $path = self::path();

        return $code !== '' && is_file($path) && hash_equals(trim((string) file_get_contents($path)), trim($code));
    }

    public static function forget(): void
    {
        @unlink(self::path());
    }
}
