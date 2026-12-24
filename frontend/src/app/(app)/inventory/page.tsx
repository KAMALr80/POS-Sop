"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Boxes,
  Download,
  History,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/form";
import { ItemForm } from "@/components/item-form";
import {
  LabelDialog,
  type LabelEntry,
  suggestedCopies,
} from "@/components/labels";
import { PageHeader } from "@/components/page-header";
import { StatTile } from "@/components/stat-tile";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { del, errorText, get, post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { downloadCsv, parseCsv } from "@/lib/csv";
import {
  halfUp,
  money,
  moneyShort,
  qtyText,
  toMilli,
  today,
  when,
} from "@/lib/money";
import { useItems } from "@/lib/queries";
import { useFeature } from "@/lib/subscription";
import type { Item, StockMove } from "@/lib/types";
import { cn } from "@/lib/utils";

const CSV_HEAD = [
  "name",
  "barcode",
  "unit",
  "hsn",
  "gst_rate",
  "mrp",
  "price",
  "cost",
  "opening_stock",
  "min_stock",
  "category",
  "brand",
  "offer_price",
  "offer_from",
  "offer_to",
  "bulk_qty",
  "bulk_price",
];
const SHOW = 300;
const isLow = (i: Item) =>
  i.stock < 0 || (i.min_stock > 0 && i.stock <= i.min_stock);
const offerOn = (i: Item) => {
  const d = today();
  return (
    i.offer_price > 0 && (i.offer_from || d) <= d && d <= (i.offer_to || d)
  );
};

export default function InventoryPage() {
  const { isOwner } = useAuth();
  const canImport = useFeature("import");
  const qc = useQueryClient();
  const items = useItems();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [lowOnly, setLowOnly] = useState(false);
  const [editing, setEditing] = useState<Item | null | "new">(null);
  const [stockOf, setStockOf] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const [labels, setLabels] = useState<LabelEntry[] | null>(null);
  const [importRows, setImportRows] = useState<Record<string, string>[] | null>(
    null,
  );
  const file = useRef<HTMLInputElement>(null);

  const all = useMemo(() => items.data ?? [], [items.data]);
  const categories = useMemo(
    () => [...new Set(all.map((i) => i.category).filter(Boolean))].sort(),
    [all],
  );
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter(
      (i) =>
        (cat === "all" || i.category === cat) &&
        (!lowOnly || isLow(i)) &&
        words.every((w) =>
          `${i.name} ${i.barcode ?? ""} ${i.brand} ${i.category}`
            .toLowerCase()
            .includes(w),
        ),
    );
  }, [all, q, cat, lowOnly]);
  const stats = useMemo(
    () => ({
      low: all.filter(isLow).length,
      value: all.reduce(
        (a, i) =>
          a +
          (i.stock > 0
            ? halfUp(i.stock * (isOwner ? (i.cost ?? 0) : i.price), 1000)
            : 0),
        0,
      ),
    }),
    [all, isOwner],
  );

  const remove = useMutation({
    mutationFn: (it: Item) => del(`items/${it.id}`),
    onSuccess: () => {
      toast.success("Item removed from the list");
      void qc.invalidateQueries({ queryKey: ["items"] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const importCsv = useMutation({
    mutationFn: (rows: Record<string, string>[]) =>
      post<{ count: number }>("items/import", { rows }),
    onSuccess: (r) => {
      toast.success(`${r.count} items imported`);
      setImportRows(null);
      void qc.invalidateQueries({ queryKey: ["items"] });
    },
    onError: (e) => toast.error(errorText(e), { duration: 10000 }),
  });

  const exportCsv = () =>
    downloadCsv(
      `items-${today()}.csv`,
      [...CSV_HEAD, "current_stock"],
      all.map((i) => [
        i.name,
        i.barcode,
        i.unit,
        i.hsn,
        i.gst_rate,
        i.mrp / 100,
        i.price / 100,
        (i.cost ?? 0) / 100,
        "",
        i.min_stock / 1000,
        i.category,
        i.brand,
        i.offer_price / 100,
        i.offer_from,
        i.offer_to,
        i.bulk_qty / 1000,
        i.bulk_price / 100,
        i.stock / 1000,
      ]),
    );

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Inventory"
        description="Every item you sell, its price and how much is on the shelf."
        actions={
          isOwner && (
            <>
              <input
                ref={file}
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const rows = parseCsv(await f.text());
                  if (!rows.length || !("name" in rows[0]))
                    return toast.error(
                      "The CSV needs a 'name' column. Export first to see the format.",
                    );
                  setImportRows(rows);
                }}
              />
              {canImport && (
                <Button variant="outline" onClick={() => file.current?.click()}>
                  <Upload /> Import CSV
                </Button>
              )}
              <Button
                variant="outline"
                onClick={exportCsv}
                disabled={!all.length}
              >
                <Download /> Export CSV
              </Button>
              <Button onClick={() => setEditing("new")}>
                <Plus /> New item
              </Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile
          label="Items"
          value={items.isPending ? null : String(all.length)}
        />
        <StatTile
          label="Low or out of stock"
          value={items.isPending ? null : String(stats.low)}
          tone={stats.low ? "bad" : undefined}
          action={
            stats.low > 0 && !lowOnly
              ? { label: "Show", onClick: () => setLowOnly(true) }
              : undefined
          }
        />
        <StatTile
          label={
            isOwner ? "Stock value at cost" : "Stock value at selling price"
          }
          value={items.isPending ? null : moneyShort(stats.value)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1 max-md:basis-full">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            className="h-9 pl-9"
            placeholder="Name, barcode, brand or category"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={cat} onValueChange={setCat}>
          <SelectTrigger className="h-9 w-48" aria-label="Category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Switch checked={lowOnly} onCheckedChange={setLowOnly} /> Low stock
          only
        </Label>
      </div>

      <Card className="gap-0 overflow-hidden py-0 max-md:rounded-2xl">
        {items.isPending ? (
          <TableSkeleton />
        ) : items.isError ? (
          <ErrorState error={items.error} retry={() => items.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={all.length ? "No item matches" : "No items yet"}
            hint={
              all.length
                ? "Try another word or clear the filters."
                : isOwner
                  ? "Add items one by one, or import a CSV file."
                  : "The owner adds items."
            }
            action={
              !all.length && isOwner ? (
                <Button onClick={() => setEditing("new")}>
                  <Plus /> New item
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <TableHeader className="max-md:hidden">
              <TableRow className="bg-muted/40">
                <TableHead className="pl-4">Item</TableHead>
                <TableHead className="hidden lg:table-cell">
                  HSN · GST
                </TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  MRP
                </TableHead>
                <TableHead className="text-right">Price</TableHead>
                {isOwner && (
                  <TableHead className="hidden text-right md:table-cell">
                    Cost
                  </TableHead>
                )}
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.slice(0, SHOW).map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="max-w-72 pl-4">
                    <div className="truncate font-medium">{i.name}</div>
                    <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-mono">{i.barcode}</span>
                      {(i.category || i.brand) && (
                        <span>
                          {[i.category, i.brand].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden lg:table-cell">
                    {i.hsn || "–"} · {i.gst_rate}%
                  </TableCell>
                  <TableCell className="tabular text-muted-foreground hidden text-right md:table-cell">
                    {i.mrp ? money(i.mrp) : "–"}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="tabular font-medium">{money(i.price)}</div>
                    <div className="flex justify-end gap-1">
                      {offerOn(i) && (
                        <Badge
                          variant="secondary"
                          className="text-success px-1.5 py-0 text-[10px]"
                        >
                          Offer {money(i.offer_price)}
                        </Badge>
                      )}
                      {i.bulk_qty > 0 && i.bulk_price > 0 && (
                        <Badge
                          variant="secondary"
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {qtyText(i.bulk_qty)}+ at {money(i.bulk_price)}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  {isOwner && (
                    <TableCell className="tabular text-muted-foreground hidden text-right md:table-cell">
                      {money(i.cost ?? 0)}
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <span
                      className={cn(
                        "tabular font-medium",
                        isLow(i) && "text-destructive",
                      )}
                    >
                      {isLow(i) && (
                        <TriangleAlert className="mr-1 inline size-3.5 align-[-2px]" />
                      )}
                      {qtyText(i.stock)}{" "}
                      <span className="text-muted-foreground font-normal">
                        {i.unit}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="pr-4">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Actions for ${i.name}`}
                        >
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {isOwner && (
                          <>
                            <DropdownMenuItem onSelect={() => setEditing(i)}>
                              <Pencil /> Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setStockOf(i.id)}>
                              <History /> Stock & history
                            </DropdownMenuItem>
                          </>
                        )}
                        <DropdownMenuItem
                          onSelect={() => setLabels([{ item: i, copies: 1 }])}
                        >
                          <Printer /> Print label
                        </DropdownMenuItem>
                        {isOwner && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => setRemoving(i)}
                            >
                              <Trash2 /> Remove
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {list.length > SHOW && (
          <p className="text-muted-foreground border-t px-4 py-2.5 text-sm">
            Showing {SHOW} of {list.length}. Search to find the rest.
          </p>
        )}
      </Card>

      <ItemForm
        open={editing !== null}
        item={editing === "new" ? null : editing}
        categories={categories}
        onClose={() => setEditing(null)}
        onSaved={(s) => {
          if (editing === "new")
            setLabels([
              { item: s, copies: suggestedCopies(s.unit, s.opening) },
            ]);
        }}
      />
      <StockDialog
        item={
          stockOf === null ? null : (all.find((i) => i.id === stockOf) ?? null)
        }
        onClose={() => setStockOf(null)}
      />
      <LabelDialog entries={labels} onClose={() => setLabels(null)} />
      <AlertDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It disappears from billing and the list. Old bills and reports
              keep it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => removing && remove.mutate(removing)}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!importRows}
        onOpenChange={(o) => !o && !importCsv.isPending && setImportRows(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Import {importRows?.length} items?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Items with the same barcode or name are updated; blank cells keep
              the old value. If any line has a mistake nothing is imported and
              you are told which line.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={importCsv.isPending}>
              Cancel
            </AlertDialogCancel>
            <Button
              onClick={() => importRows && importCsv.mutate(importRows)}
              disabled={importCsv.isPending}
            >
              {importCsv.isPending && <Loader2 className="animate-spin" />}{" "}
              Import
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const REASONS: [string, string][] = [
  ["count", "Physical count"],
  ["damaged/expired", "Damaged / expired"],
  ["breakage", "Breakage"],
  ["own use", "Own use"],
];

/** Correct the stock to what is on the shelf, and see every movement. */
function StockDialog({
  item,
  onClose,
}: {
  item: Item | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const history = useQuery({
    queryKey: ["stock-history", item?.id],
    queryFn: () => get<StockMove[]>(`items/${item?.id}/history`),
    enabled: !!item,
  });
  const [count, setCount] = useState("");
  const [reason, setReason] = useState("count");
  const [shownFor, setShownFor] = useState<number | null>(null);
  if (shownFor !== (item?.id ?? null)) {
    setShownFor(item?.id ?? null);
    if (item) {
      setCount(qtyText(Math.max(item.stock, 0)));
      setReason("count");
    }
  }
  const save = useMutation({
    mutationFn: () => {
      const m = toMilli(count);
      if (m === null || m < 0) throw new Error("Enter the counted stock");
      return post(`items/${item?.id}/adjust`, { new_stock: m, reason });
    },
    onSuccess: () => {
      toast.success("Stock corrected");
      void qc.invalidateQueries({ queryKey: ["items"] });
      void qc.invalidateQueries({ queryKey: ["stock-history", item?.id] });
      onClose();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{item?.name}</DialogTitle>
          <DialogDescription>
            System stock {item && qtyText(item.stock)} {item?.unit}. Changes are
            written to the audit log.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <TextField
            label={`Actual stock (${item?.unit})`}
            value={count}
            onChange={setCount}
            inputMode="decimal"
            autoFocus
          />
          <div className="flex flex-col gap-1.5">
            <Label className="text-[13px]">Reason</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Correct
            stock
          </Button>
        </form>
        <div className="max-h-80 overflow-y-auto rounded-lg border">
          {history.isPending ? (
            <TableSkeleton rows={4} cols={4} />
          ) : history.isError ? (
            <ErrorState error={history.error} retry={() => history.refetch()} />
          ) : history.data.length === 0 ? (
            <p className="text-muted-foreground py-8 text-center text-sm">
              No stock movements yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>What</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="hidden sm:table-cell">By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.data.map((m, k) => (
                  <TableRow key={k}>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {when(m.ts, true)}
                    </TableCell>
                    <TableCell className="capitalize">
                      {m.reason}{" "}
                      {m.ref && (
                        <span className="text-muted-foreground font-mono text-xs normal-case">
                          {m.ref}
                        </span>
                      )}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "tabular text-right font-medium",
                        m.qty < 0 ? "text-destructive" : "text-success",
                      )}
                    >
                      {m.qty > 0 ? "+" : ""}
                      {qtyText(m.qty)}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden sm:table-cell">
                      {m.user}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
