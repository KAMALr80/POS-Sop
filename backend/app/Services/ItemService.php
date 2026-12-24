<?php

namespace App\Services;

use App\Models\User;
use App\Support\Input;
use App\Support\Pos;
use App\Support\PosError;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/** Items, barcodes, CSV import and stock corrections. Ported from logic.py. */
final class ItemService
{
    public const CSV_COLUMNS = ['name', 'barcode', 'unit', 'hsn', 'gst_rate', 'mrp', 'price', 'cost', 'opening_stock',
        'min_stock', 'category', 'brand', 'offer_price', 'offer_from', 'offer_to', 'bulk_qty', 'bulk_price'];

    private const MONEY_COLUMNS = ['mrp', 'price', 'cost', 'offer_price', 'bulk_price'];

    private const QTY_COLUMNS = ['opening_stock', 'min_stock', 'bulk_qty'];

    public static function present(object $r, User $user): array
    {
        $d = (array) $r;
        foreach (['id', 'mrp', 'price', 'cost', 'stock', 'min_stock', 'offer_price', 'bulk_qty', 'bulk_price'] as $k) {
            $d[$k] = (int) $d[$k];
        }
        $d['gst_rate'] = (float) $d['gst_rate'];
        $d['active'] = (bool) $d['active'];
        if (! $user->isOwner()) {
            unset($d['cost']);
        }

        return $d;
    }

    public static function list(User $user): array
    {
        $offers = SubscriptionService::has('loyalty');

        return DB::table('items')->where('active', true)->orderBy('name')->get()
            ->map(fn ($r) => ($offers ? [] : ['offer_price' => 0, 'offer_from' => null, 'offer_to' => null, 'bulk_qty' => 0, 'bulk_price' => 0])
                + self::present($r, $user))->all();
    }

    /** In-store EAN-13. Numbers starting with 2 are reserved for shops' own use. */
    public static function newBarcode(int $itemId): string
    {
        for ($prefix = 20; $prefix < 30; $prefix++) {
            $body = sprintf('%d%010d', $prefix, $itemId);
            $code = $body.Pos::ean13Check($body);
            if (! DB::table('items')->where('barcode', $code)->exists()) {
                return $code;
            }
        }
        throw new PosError('Could not generate a barcode');
    }

    /** @return array{id:int, barcode:string} */
    public static function save(User $user, array $data): array
    {
        $d = Input::of($data);
        $name = $d->text('name', 'Item name', true);
        $barcode = $d->text('barcode', limit: 60) ?: null;
        $unit = $d->choice('unit', Pos::UNITS, 'pcs');
        $hsn = $d->text('hsn', limit: 8);
        if ($hsn !== '' && ! ctype_digit($hsn)) {
            throw new PosError('HSN must be digits only');
        }
        $rateBp = $d->rateBp('gst_rate');
        $mrp = $d->paise('mrp', 'MRP');
        $price = $d->paise('price', 'Selling price');
        if ($price <= 0) {
            throw new PosError('Enter the selling price');
        }
        if ($mrp && $price > $mrp) {
            throw new PosError("{$name}: selling price cannot exceed MRP");
        }
        $iid = $d->id();
        if ($barcode !== null) {
            $dup = DB::table('items')->where('barcode', $barcode)->where('id', '<>', $iid)->first();
            if ($dup) {
                throw new PosError("This barcode already belongs to '{$dup->name}'");
            }
        }
        $offer = $d->paise('offer_price', 'Offer price');
        $bulk = $d->paise('bulk_price', 'Bulk price');
        $bulkQty = $d->milli('bulk_qty', 'Bulk quantity');
        if ($offer > $price || $bulk > $price) {
            throw new PosError("{$name}: offer and bulk prices cannot be above the selling price");
        }
        $offerFrom = $d->date('offer_from', 'Offer date');
        $offerTo = $d->date('offer_to', 'Offer date');
        if ($offerFrom && $offerTo && $offerFrom > $offerTo) {
            throw new PosError('Offer start date is after its end date');
        }
        if (! SubscriptionService::has('loyalty')) {
            // keep what was set on a bigger plan (it comes back after an upgrade), but nothing new
            $kept = $iid ? DB::table('items')->where('id', $iid)->first() : null;
            if (($offer && $offer !== (int) ($kept->offer_price ?? 0)) || ($bulk && $bulk !== (int) ($kept->bulk_price ?? 0))) {
                SubscriptionService::needFeature('loyalty');
            }
            [$offer, $offerFrom, $offerTo] = [(int) ($kept->offer_price ?? 0), $kept->offer_from ?? null, $kept->offer_to ?? null];
            [$bulk, $bulkQty] = [(int) ($kept->bulk_price ?? 0), (int) ($kept->bulk_qty ?? 0)];
        }
        $vals = [
            'name' => $name, 'barcode' => $barcode, 'unit' => $unit, 'hsn' => $hsn, 'gst_rate' => $rateBp / 100,
            'mrp' => $mrp, 'price' => $price, 'min_stock' => $d->milli('min_stock', 'Min stock'),
            'category' => $d->text('category', limit: 40), 'brand' => $d->text('brand', limit: 40),
            'offer_price' => $offer, 'offer_from' => $offerFrom, 'offer_to' => $offerTo,
            'bulk_qty' => $bulkQty, 'bulk_price' => $bulk,
        ];
        try {
            if ($iid) {
                $old = Core::one(DB::table('items')->where('id', $iid)->lockForUpdate()->first());
                if ([(int) $old->price, (int) $old->mrp] !== [$price, $mrp]) {
                    Core::audit($user->id, 'price changed',
                        "{$name}: ".Pos::rupees((int) $old->price).' to '.Pos::rupees($price).', MRP '.Pos::rupees($mrp));
                }
                if ($d->has('cost')) {
                    $vals['cost'] = $d->paise('cost', 'Cost');
                }
                DB::table('items')->where('id', $iid)->update($vals);
            } else {
                SubscriptionService::needRoom('items');
                $vals['cost'] = $d->paise('cost', 'Cost');
                $opening = $d->milli('opening_stock', 'Opening stock');
                $iid = DB::table('items')->insertGetId($vals);
                if ($opening) {
                    Core::move($iid, $opening, 'opening', '', $user->id);
                }
            }
        } catch (UniqueConstraintViolationException) {
            throw new PosError('This barcode already belongs to another item');
        }
        if ($barcode === null) {
            $barcode = self::newBarcode($iid);
            DB::table('items')->where('id', $iid)->update(['barcode' => $barcode]);
        }

        return ['id' => $iid, 'barcode' => $barcode];
    }

    /** Hidden rather than deleted so history survives; the barcode becomes free. */
    public static function delete(User $user, int $id): array
    {
        $it = Core::one(DB::table('items')->where('id', $id)->lockForUpdate()->first());
        DB::table('items')->where('id', $id)->update(['active' => false, 'barcode' => null]);
        Core::audit($user->id, 'item removed', $it->name);

        return ['ok' => true];
    }

    /**
     * CSV rows as text, money in rupees ("44.50"), quantities in units. Update when barcode or
     * name matches, else create. One bad row and nothing is imported (the request is one transaction).
     */
    public static function import(User $user, array $rows): array
    {
        $done = 0;
        foreach (array_values($rows) as $i => $row) {
            $line = $i + 2;
            if (! is_array($row)) {
                throw new PosError('Invalid CSV');
            }
            try {
                $bc = Input::cleanText($row['barcode'] ?? '');
                $name = Input::cleanText($row['name'] ?? '');
                $old = null;
                if ($bc !== '') {
                    $old = DB::table('items')->where('barcode', $bc)->first();
                }
                if (! $old && $name !== '') {
                    $old = DB::table('items')->where('name', $name)->where('active', true)->first();
                }
                $data = [];
                if ($old) { // blank columns keep the old value
                    $data = (array) $old;
                    $data['gst_rate'] = (string) (float) $old->gst_rate;
                }
                foreach ($row as $k => $v) {
                    if ($k === 'id' || ! in_array($k, self::CSV_COLUMNS, true) || trim((string) $v) === '') {
                        continue;
                    }
                    if (in_array($k, self::MONEY_COLUMNS, true) || in_array($k, self::QTY_COLUMNS, true)) {
                        $scale = in_array($k, self::MONEY_COLUMNS, true) ? 100 : 1000;
                        $v = Pos::parseDecimal($v, $scale) ?? throw new PosError("{$k}: not a valid number");
                    }
                    $data[$k] = $v;
                }
                if ($old) {
                    $data['id'] = $old->id;
                }
                self::save($user, $data);
            } catch (PosError $e) {
                throw new PosError("CSV line {$line}: {$e->getMessage()}. Nothing was imported.");
            }
            $done++;
        }

        return ['count' => $done];
    }

    public static function adjust(User $user, int $itemId, array $data): array
    {
        $d = Input::of($data);
        $it = Core::one(Core::lockItems([$itemId])[$itemId] ?? null);
        $new = $d->milli('new_stock', 'New stock');
        $reason = $d->text('reason', 'Reason', true);
        if ($new !== (int) $it->stock) {
            Core::move($it->id, $new - (int) $it->stock, 'adjust: '.$reason, '', $user->id);
            Core::audit($user->id, 'stock changed', "{$it->name}: ".Pos::qty((int) $it->stock).' to '.Pos::qty($new)." ({$reason})");
        }

        return ['ok' => true];
    }

    public static function history(int $itemId): array
    {
        return DB::table('stock_moves as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.item_id', $itemId)->orderByDesc('m.id')->limit(100)
            ->get(['m.ts', 'm.qty', 'm.reason', 'm.ref', 'u.name as user'])
            ->map(fn ($r) => ['ts' => $r->ts, 'qty' => (int) $r->qty, 'reason' => $r->reason, 'ref' => $r->ref, 'user' => $r->user])
            ->all();
    }

    /** Physical count: replace system stock for the counted items only. */
    public static function stocktake(User $user, array $counts): array
    {
        if (! $counts) {
            throw new PosError('Scan at least one item');
        }
        $items = Core::lockItems(array_keys($counts));
        $changed = 0;
        foreach ($counts as $itemId => $value) {
            $it = $items[(int) $itemId] ?? null;
            if (! $it || ! $it->active) {
                throw PosError::notFound('Item not found');
            }
            $new = Input::asMilli($value, $it->name.' count');
            if ($new !== (int) $it->stock) {
                Core::move($it->id, $new - (int) $it->stock, 'stock take', '', $user->id);
                Core::audit($user->id, 'stock changed', "{$it->name}: ".Pos::qty((int) $it->stock).' to '.Pos::qty($new).' (stock take)');
                $changed++;
            }
        }

        return ['counted' => count($counts), 'changed' => $changed];
    }
}
