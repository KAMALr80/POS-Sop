"use client";

import { PackageCheck, Printer, ScanBarcode, Trash2, X } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ItemSearch } from "@/components/item-search";
import { LabelDialog, type LabelEntry, PosLabel, suggestedCopies } from "@/components/labels";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localStore } from "@/lib/client";
import { useItems } from "@/lib/queries";

/** The print queue survives a refresh: item ids and copies. */
const queue = localStore<{ id: number; n: number }[]>("pos_label_queue", []);

export default function LabelsPage() {
  const items = useItems();
  const list = useSyncExternalStore(queue.subscribe, queue.get, queue.server);
  const [printing, setPrinting] = useState<LabelEntry[] | null>(null);
  const byId = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const rows = list.flatMap((q) => {
    const it = byId.get(q.id);
    return it ? [{ ...q, it }] : [];
  });

  const add = (id: number, n = 1) => {
    const cur = queue.get();
    const has = cur.find((x) => x.id === id);
    queue.set(has ? cur.map((x) => (x.id === id ? { ...x, n: x.n + n } : x)) : [...cur, { id, n }]);
  };

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Barcode labels"
        description="Every item gets its own barcode. Print stickers here and put them on the packs."
        actions={
          <>
            <Button
              variant="outline"
              disabled={!items.data}
              onClick={() => {
                const inStock = (items.data ?? []).filter((i) => i.stock >= 1000 && i.barcode);
                if (!inStock.length) return toast.error("No item has stock");
                queue.set(inStock.map((i) => ({ id: i.id, n: suggestedCopies(i.unit, i.stock) })));
              }}
            >
              <PackageCheck /> All items in stock
            </Button>
            <Button variant="outline" disabled={!list.length} onClick={() => queue.set([])}>
              <Trash2 /> Clear list
            </Button>
            <Button
              disabled={!rows.length}
              onClick={() => setPrinting(rows.map((r) => ({ item: r.it, copies: r.n })))}
            >
              <Printer /> Preview and print
            </Button>
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-3">
          {items.isPending ? (
            <Skeleton className="h-12 rounded-xl" />
          ) : items.isError ? (
            <Card>
              <ErrorState error={items.error} retry={() => items.refetch()} />
            </Card>
          ) : (
            <ItemSearch items={items.data} onPick={(it) => add(it.id)} autoFocus showStock placeholder="Scan or search an item to add its label" />
          )}
          <Card className="gap-0 overflow-hidden py-0">
            {rows.length === 0 ? (
              <EmptyState icon={ScanBarcode} title="No labels in the list" hint="Scan or search items above. Scanning the same item again adds one more label." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="pl-4">Item</TableHead>
                    <TableHead>Barcode</TableHead>
                    <TableHead className="w-28 text-right">Labels</TableHead>
                    <TableHead className="w-12 pr-4" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="pl-4 font-medium">{r.it.name}</TableCell>
                      <TableCell className="text-muted-foreground font-mono text-xs">{r.it.barcode}</TableCell>
                      <TableCell>
                        <Input
                          aria-label={`Labels for ${r.it.name}`}
                          inputMode="numeric"
                          className="tabular h-8 text-right"
                          value={String(r.n)}
                          onChange={(e) => {
                            const n = Math.min(500, Number(e.target.value.replace(/\D/g, "")) || 0);
                            queue.set(queue.get().map((x) => (x.id === r.id ? { ...x, n } : x)));
                          }}
                        />
                      </TableCell>
                      <TableCell className="pr-4">
                        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${r.it.name}`} onClick={() => queue.set(queue.get().filter((x) => x.id !== r.id))}>
                          <X />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {rows.length > 0 && (
              <p className="text-muted-foreground border-t px-4 py-2.5 text-sm">
                {rows.length} item{rows.length === 1 ? "" : "s"} · {rows.reduce((a, r) => a + r.n, 0)} labels
              </p>
            )}
          </Card>
        </div>
        <Card className="h-fit gap-3 p-4">
          <p className="text-sm font-medium">What a label shows</p>
          <div className="bg-muted/60 flex justify-center rounded-lg border py-6">
            <div className="origin-center scale-[1.35] shadow-sm">
              <PosLabel item={rows[0]?.it ?? { name: "Toor Dal 1kg", barcode: "8901000000039", price: 14900, mrp: 16000 }} size="50x25" />
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Item name, the barcode (EAN-13 when it is a valid retail code, otherwise Code 128), MRP and your price. Roll sizes 50 × 25 and 38 × 25 mm, or
            an A4 sheet with three columns.
          </p>
        </Card>
      </div>
      <LabelDialog entries={printing} onClose={() => setPrinting(null)} />
    </div>
  );
}
