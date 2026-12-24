<?php

namespace Tests\Unit;

use App\Support\Pos;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/**
 * Parity with logic.py: golden vectors were produced by running the Python functions
 * (tests/fixtures/make_golden.py), so any difference in rounding shows up here.
 */
class PosMathTest extends TestCase
{
    private static array $golden;

    public static function setUpBeforeClass(): void
    {
        self::$golden = json_decode(file_get_contents(__DIR__.'/../fixtures/golden.json'), true);
    }

    public function test_split_tax_matches_python(): void
    {
        $bad = [];
        foreach (self::$golden['split_tax'] as [$amount, $rate, $taxable, $half]) {
            [$t, $c, $s] = Pos::splitTax($amount, Pos::rateBp($rate));
            if ([$t, $c, $s] !== [$taxable, $half, $half]) {
                $bad[] = "{$amount} @ {$rate}%: python {$taxable}/{$half}, php {$t}/{$c}";
            }
        }
        $this->assertSame([], array_slice($bad, 0, 10), count($bad).' mismatches');
        $this->assertGreaterThan(10000, count(self::$golden['split_tax']));
    }

    public function test_ean13_fy_and_best_price_match_python(): void
    {
        foreach (self::$golden['ean13'] as [$body, $check]) {
            $this->assertSame($check, Pos::ean13Check($body), $body);
        }
        foreach (self::$golden['fy'] as [$day, $code]) {
            $this->assertSame($code, Pos::fyCode(CarbonImmutable::parse($day)), $day);
        }
        foreach (self::$golden['best_price'] as $case) {
            $this->assertSame($case['price'], Pos::bestPrice($case['item'], $case['qty'], $case['today']), json_encode($case));
        }
    }

    public function test_half_up_and_decimal_parsing(): void
    {
        $this->assertSame([3, 3, 2, 0], [Pos::halfUp(5, 2), Pos::halfUp(25, 10), Pos::halfUp(24, 10), Pos::halfUp(0, 7)]);
        $this->assertSame(4450, Pos::parseDecimal('44.50', 100));
        $this->assertSame(4450, Pos::parseDecimal('44.5', 100));
        $this->assertSame(10, Pos::parseDecimal('0.095', 100)); // half up on the dropped digit
        $this->assertSame(1250, Pos::parseDecimal('1.25', 1000));
        $this->assertSame(123400, Pos::parseDecimal('1,234', 100));
        $this->assertSame(0, Pos::parseDecimal('', 100));
        $this->assertNull(Pos::parseDecimal('abc', 100));
        $this->assertNull(Pos::parseDecimal('1.2.3', 100));
        $this->assertNull(Pos::parseDecimal('.', 100));
        $this->assertSame('1.25', Pos::qty(1250));
        $this->assertSame('-3', Pos::qty(-3000));
        $this->assertSame(2, Pos::roundEven(2.5));
        $this->assertSame(4, Pos::roundEven(3.5));
    }
}
