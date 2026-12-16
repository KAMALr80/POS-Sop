<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/**
 * Reads and checks one request body. Same rules and messages as num()/paise()/milli()/text() in logic.py,
 * except that money and quantity arrive as integers (paise and thousandths), never as floats.
 */
final class Input
{
    public function __construct(private readonly array $data) {}

    public static function of(array $data): self
    {
        return new self($data);
    }

    public function has(string $key): bool
    {
        return array_key_exists($key, $this->data) && $this->data[$key] !== null && $this->data[$key] !== '';
    }

    public function raw(string $key, mixed $default = null): mixed
    {
        return $this->data[$key] ?? $default;
    }

    public function all(): array
    {
        return $this->data;
    }

    /** A whole number in [lo, hi]. Accepts 12, "12" and 12.0; rejects 12.5, "abc", true. */
    public static function integer(mixed $v, string $name, int $lo, int $hi, ?callable $show = null): int
    {
        $show ??= fn (int $x) => (string) $x;
        if ($v === null || $v === '') {
            $v = 0;
        }
        if (is_string($v) && preg_match('/^\s*-?\d+\s*$/', $v)) {
            $v = (int) trim($v);
        } elseif (is_float($v) && is_finite($v) && floor($v) === $v && abs($v) < 9.0e15) {
            $v = (int) $v;
        }
        if (! is_int($v)) {
            throw new PosError("{$name}: not a valid number");
        }
        if ($v < $lo || $v > $hi) {
            throw new PosError("{$name}: must be between {$show($lo)} and {$show($hi)}");
        }

        return $v;
    }

    public static function asPaise(mixed $v, string $name = 'amount', int $lo = 0, int $hi = Pos::MAX_PAISE): int
    {
        return self::integer($v, $name, $lo, $hi, fn (int $x) => '₹'.Pos::qty($x * 10));
    }

    public static function asMilli(mixed $v, string $name = 'qty', int $lo = 0, int $hi = Pos::MAX_MILLI): int
    {
        return self::integer($v, $name, $lo, $hi, fn (int $x) => Pos::qty($x));
    }

    /** Integer paise, at least $lo. */
    public function paise(string $key, string $name = 'amount', int $lo = 0, int $hi = Pos::MAX_PAISE): int
    {
        return self::asPaise($this->data[$key] ?? 0, $name, $lo, $hi);
    }

    /** Integer thousandths of a unit, at least $lo. */
    public function milli(string $key, string $name = 'qty', int $lo = 0, int $hi = Pos::MAX_MILLI): int
    {
        return self::asMilli($this->data[$key] ?? 0, $name, $lo, $hi);
    }

    public function id(string $key = 'id'): int
    {
        $v = $this->data[$key] ?? 0;

        return is_numeric($v) && (int) $v == $v && (int) $v > 0 ? (int) $v : 0;
    }

    public function text(string $key, string $name = '', bool $required = false, int $limit = 200): string
    {
        return self::cleanText($this->data[$key] ?? null, $name, $required, $limit);
    }

    public static function cleanText(mixed $v, string $name = '', bool $required = false, int $limit = 200): string
    {
        if (is_array($v) || is_object($v)) {
            throw new PosError(($name ?: 'Value').': invalid text');
        }
        if (is_bool($v)) {
            $v = $v ? '1' : '0';
        }
        $s = mb_substr(trim((string) ($v ?? '')), 0, $limit);
        $s = trim($s);
        if ($required && $s === '') {
            throw new PosError("{$name} is required");
        }

        return $s;
    }

    /** YYYY-MM-DD or null when blank. */
    public function date(string $key, string $name): ?string
    {
        return self::cleanDate($this->data[$key] ?? null, $name);
    }

    public static function cleanDate(mixed $v, string $name): ?string
    {
        $s = self::cleanText($v, $name, false, 10);
        if ($s === '') {
            return null;
        }
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $s);
        if (! $d || $d->format('Y-m-d') !== $s) {
            throw new PosError("{$name}: invalid date");
        }

        return $s;
    }

    /** GST % with up to two decimals, 0 to 100, returned as basis points. */
    public function rateBp(string $key, string $name = 'GST %'): int
    {
        $v = $this->data[$key] ?? 0;
        $bp = is_bool($v) || is_array($v) ? null : Pos::parseDecimal($v, 100);
        if ($bp === null) {
            throw new PosError("{$name}: not a valid number");
        }
        if ($bp < 0 || $bp > 10000) {
            throw new PosError("{$name}: must be between 0 and 100");
        }

        return $bp;
    }

    public static function gstin(mixed $v): string
    {
        $s = strtoupper(self::cleanText($v));
        if ($s !== '' && ! preg_match('/^\d{2}[A-Z0-9]{13}$/', $s)) {
            throw new PosError('GSTIN must be 15 characters, e.g. 27ABCDE1234F1Z5');
        }

        return $s;
    }

    /** One of $allowed, else $default (same as the "x if x in (...) else default" pattern in logic.py). */
    public function choice(string $key, array $allowed, string $default): string
    {
        $v = $this->data[$key] ?? null;

        return is_string($v) && in_array($v, $allowed, true) ? $v : $default;
    }

    /** @return array<int|string, mixed> */
    public function list(string $key): array
    {
        $v = $this->data[$key] ?? [];

        return is_array($v) ? $v : throw new PosError('Invalid data');
    }

    /** Range from ?from=YYYY-MM-DD&to=YYYY-MM-DD, defaulting to today. */
    public function range(): array
    {
        $today = Pos::today()->toDateString();
        $out = [];
        foreach (['from', 'to'] as $k) {
            $v = $this->data[$k] ?? '';
            $v = is_string($v) && $v !== '' ? $v : $today;
            $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $v);
            if (! $d || $d->format('Y-m-d') !== $v) {
                throw new PosError('Invalid date');
            }
            $out[] = $v;
        }

        return $out;
    }

    public static function day(string $ymd): CarbonImmutable
    {
        return CarbonImmutable::createFromFormat('!Y-m-d', $ymd, config('app.timezone'));
    }
}
