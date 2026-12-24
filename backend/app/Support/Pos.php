<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/**
 * Pure arithmetic shared by every service. Ported from logic.py.
 *
 * Money is integer paise, quantity is integer thousandths (milli), GST rates are
 * basis points (5% = 500). Everything here is exact integer arithmetic.
 */
final class Pos
{
    /** Largest accepted amount for one price or payment: ₹1 crore. Keeps every product inside 64-bit integers. */
    public const MAX_PAISE = 1_000_000_000;

    /** Largest accepted quantity: 1,000,000 units. */
    public const MAX_MILLI = 1_000_000_000;

    public const UNITS = ['pcs', 'kg', 'ltr', 'pkt', 'dozen', 'mtr'];

    public const LOOSE_UNITS = ['kg', 'ltr', 'mtr'];

    /** a/b rounded to the nearest integer, halves up (a >= 0, b > 0). Same as half_up() in logic.py. */
    public static function halfUp(int $a, int $b): int
    {
        return intdiv(2 * $a + $b, 2 * $b);
    }

    /**
     * Prices include GST: back the tax out. CGST = SGST.
     *
     * @return array{0:int,1:int,2:int} [taxable, cgst, sgst]
     */
    public static function splitTax(int $amount, int $rateBp): array
    {
        if ($rateBp <= 0) {
            return [$amount, 0, 0];
        }
        // logic.py: half = int(amount * rate / (100 + rate) / 2 + 0.5), done here without floats
        $half = self::halfUp($amount * $rateBp, 2 * (10000 + $rateBp));

        return [$amount - 2 * $half, $half, $half];
    }

    /** GST % as stored (e.g. "5.00", 18, 0.25) to basis points. */
    public static function rateBp(int|float|string|null $rate): int
    {
        return (int) round(((float) $rate) * 100);
    }

    /** Financial year code, April to March: 2026-12-16 -> "2627". */
    public static function fyCode(?CarbonImmutable $day = null): string
    {
        $day ??= self::today();
        $y = $day->month >= 4 ? $day->year : $day->year - 1;

        return sprintf('%02d%02d', $y % 100, ($y + 1) % 100);
    }

    public static function today(): CarbonImmutable
    {
        return CarbonImmutable::now(config('app.timezone'))->startOfDay();
    }

    public static function now(): string
    {
        return CarbonImmutable::now(config('app.timezone'))->format('Y-m-d H:i:s');
    }

    public static function ean13Check(string $first12): string
    {
        $total = 0;
        foreach (str_split($first12) as $i => $d) {
            $total += (int) $d * ($i % 2 ? 3 : 1);
        }

        return (string) ((10 - $total % 10) % 10);
    }

    /**
     * Lowest price this item qualifies for. $qty is milli. Same rules as best_price() in logic.py.
     *
     * @param  array{price:int,offer_price:int,offer_from:?string,offer_to:?string,bulk_qty:int,bulk_price:int}|object  $item
     */
    public static function bestPrice(array|object $item, int $qty, ?string $today = null): int
    {
        $item = (array) $item;
        $today ??= self::today()->toDateString();
        $price = (int) $item['price'];
        $from = $item['offer_from'] ?: $today;
        $to = $item['offer_to'] ?: $today;
        if ((int) $item['offer_price'] && $from <= $today && $today <= $to) {
            $price = min($price, (int) $item['offer_price']);
        }
        if ((int) $item['bulk_qty'] && (int) $item['bulk_price'] && $qty >= (int) $item['bulk_qty']) {
            $price = min($price, (int) $item['bulk_price']);
        }

        return $price;
    }

    /** "₹1,234.50" style text for audit messages. */
    public static function rupees(int $paise, int $decimals = 2): string
    {
        return '₹'.number_format($paise / 100, $decimals, '.', '');
    }

    /** Quantity text without trailing zeros: 1250 -> "1.25". */
    public static function qty(int $milli): string
    {
        $s = rtrim(rtrim(number_format($milli / 1000, 3, '.', ''), '0'), '.');

        return $s === '-0' ? '0' : $s;
    }

    /**
     * Parse a decimal written by a person ("44.50", "1,250", " 3 ") into an integer of 1/$scale units.
     * Used for CSV import and settings, where values arrive as text. Returns null when it is not a number.
     */
    public static function parseDecimal(mixed $v, int $scale): ?int
    {
        if (is_int($v)) {
            return $v * $scale;
        }
        if (is_float($v)) {
            $v = (string) $v;
        }
        $s = str_replace([',', ' '], '', trim((string) $v));
        if ($s === '') {
            return 0;
        }
        if (! preg_match('/^(-?)(\d*)(?:\.(\d*))?$/', $s, $m) || ($m[2] === '' && ($m[3] ?? '') === '')) {
            return null;
        }
        $digits = strlen((string) $scale) - 1;
        $frac = str_pad($m[3] ?? '', $digits + 1, '0');
        $whole = (int) ($m[2] ?: '0');
        $part = (int) substr($frac, 0, $digits);
        $next = (int) $frac[$digits]; // round half up on the first dropped digit
        $value = $whole * $scale + $part + ($next >= 5 ? 1 : 0);

        return $m[1] === '-' ? -$value : $value;
    }

    /** Python's round(): halves go to the even neighbour. */
    public static function roundEven(float $x): int
    {
        return (int) round($x, 0, PHP_ROUND_HALF_EVEN);
    }
}
