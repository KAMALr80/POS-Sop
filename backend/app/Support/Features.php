<?php

namespace App\Support;

/** What a plan can switch on or off. Billing, items, barcode labels and customers are in every plan. */
final class Features
{
    public const ALL = [
        'credit' => 'Customer credit (udhaar)',
        'register' => 'Cash register and expenses',
        'reports' => 'Sales reports and GST summary',
        'purchase' => 'Purchases and supplier ledger',
        'loyalty' => 'Offers, bulk prices and loyalty points',
        'stocktake' => 'Stock take by scanning',
        'reorder' => 'Reorder and expiry alerts',
        'display' => 'Customer screen and UPI QR at billing',
        'import' => 'CSV import of items',
        'analytics' => 'Analytics and day book',
        'audit' => 'Audit log',
    ];

    public const ALWAYS = ['Billing, GST invoices and returns', 'Items, stock and barcode labels', 'Customers and their bills', 'Daily backup'];

    /** @return list<array{key:string,label:string}> */
    public static function list(): array
    {
        return array_map(fn ($k) => ['key' => $k, 'label' => self::ALL[$k]], array_keys(self::ALL));
    }
}
