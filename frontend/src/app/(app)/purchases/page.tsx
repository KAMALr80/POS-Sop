"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  Truck,
  X,
} from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { FormField, MoneyField, TextField } from "@/components/form";
import { ItemForm } from "@/components/item-form";
import { ItemSearch } from "@/components/item-search";
import {
  LabelDialog,
  type LabelEntry,
  suggestedCopies,
} from "@/components/labels";
import { LedgerDialog, type Party } from "@/components/ledger-dialog";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { SupplierForm } from "@/components/supplier-form";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { errorText, get, post } from "@/lib/api";
import { localStore, useMediaQuery } from "@/lib/client";
import {
  dateText,
  halfUp,
  money,
  qtyText,
  rupeesText,
  toMilli,
  toPaise,
} from "@/lib/money";
import { useItems } from "@/lib/queries";
import type { Item, Purchase, Supplier } from "@/lib/types";
import { cn } from "@/lib/utils";

interface DraftLine {
  item_id: number;
  name: string;
  unit: string;
  qty: string;
  cost: string;
  mrp: string;
  price: string;
  expiry: string;
}
interface Draft {
  supplier_id: number | null;
  bill_no: string;
  paid: string;
  mode: string;
  lines: DraftLine[];
}
const LINE_FIELDS = ["qty", "cost", "mrp", "price"] as const;
const LINE_LABEL: Record<(typeof LINE_FIELDS)[number], string> = {
  qty: "Qty",
  cost: "Cost ₹",
  mrp: "MRP ₹",
  price: "Sale rate ₹",
};
const EMPTY: Draft = {
  supplier_id: null,
  bill_no: "",
  paid: "",
  mode: "cash",
  lines: [],
};
/** The purchase being entered survives a refresh (a big supplier bill takes a while to type). */
const draft = localStore<Draft>("pos_purchase", EMPTY);

const useSuppliers = () =>
  useQuery({
    queryKey: ["suppliers"],
    queryFn: () => get<Supplier[]>("suppliers"),
  });

export default function PurchasesPage() {
  const [tab, setTab] = useState("new");
  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Purchases"
        description="Enter goods received: stock goes up, cost is averaged and the supplier's account is updated."
      />
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="new">New purchase</TabsTrigger>
          <TabsTrigger value="suppliers">Suppliers</TabsTrigger>
          <TabsTrigger value="history">Past purchases</TabsTrigger>
        </TabsList>
        <TabsContent value="new">
          <NewPurchase />
        </TabsContent>
        <TabsContent value="suppliers">
          <Suppliers />
        </TabsContent>
        <TabsContent value="history">
          <History />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function NewPurchase() {
  const qc = useQueryClient();
  const items = useItems();
  const suppliers = useSuppliers();
  const d = useSyncExternalStore(draft.subscribe, draft.get, draft.server);
  const [newSupplier, setNewSupplier] = useState(false);
  const [newItem, setNewItem] = useState(false);
  const [labels, setLabels] = useState<LabelEntry[] | null>(null);
  const update = (patch: Partial<Draft>) =>
    draft.set({ ...draft.get(), ...patch });
  const setLine = (i: number, patch: Partial<DraftLine>) =>
    update({
      lines: draft
        .get()
        .lines.map((l, j) => (j === i ? { ...l, ...patch } : l)),
    });
  const categories = useMemo(
    () =>
      [
        ...new Set((items.data ?? []).map((i) => i.category).filter(Boolean)),
      ].sort(),
    [items.data],
  );

  const add = (
    it: Pick<Item, "id" | "name" | "unit" | "cost" | "mrp" | "price">,
  ) =>
    update({
      lines: [
        ...draft.get().lines,
        {
          item_id: it.id,
          name: it.name,
          unit: it.unit,
          qty: "",
          cost: it.cost ? rupeesText(it.cost) : "",
          mrp: it.mrp ? rupeesText(it.mrp) : "",
          price: rupeesText(it.price),
          expiry: "",
        },
      ],
    });
  const amounts = d.lines.map((l) => {
    const q = toMilli(l.qty);
    const c = toPaise(l.cost);
    return q !== null && c !== null ? halfUp(q * c, 1000) : null;
  });
  const total =
    halfUp(
      amounts.reduce<number>((a, x) => a + (x ?? 0), 0),
      100,
    ) * 100;
  // Wide screens get a table; tablets and phones one card per line so every field stays in view.
  const wide = useMediaQuery("(min-width: 1024px)");
  const lineInput = (
    l: DraftLine,
    i: number,
    k: (typeof LINE_FIELDS)[number],
  ) => (
    <Input
      aria-label={`${k} of ${l.name}`}
      inputMode="decimal"
      autoFocus={k === "qty" && i === d.lines.length - 1 && !l.qty}
      className={cn(
        "tabular text-foreground h-8 text-right",
        (k === "qty" ? toMilli(l[k]) : toPaise(l[k])) === null &&
          "border-destructive",
      )}
      value={l[k]}
      onChange={(e) => setLine(i, { [k]: e.target.value })}
    />
  );

  const save = useMutation({
    mutationFn: () => {
      if (!d.supplier_id) throw new Error("Select a supplier");
      if (!d.lines.length) throw new Error("Add at least one item");
      const lines = d.lines.map((l) => {
        const qty = toMilli(l.qty);
        const cost = toPaise(l.cost);
        const mrp = toPaise(l.mrp);
        const price = toPaise(l.price);
        if (qty === null || qty <= 0)
          throw new Error(`${l.name}: enter the quantity received`);
        if (cost === null || mrp === null || price === null)
          throw new Error(`${l.name}: enter rates in rupees`);
        return { item_id: l.item_id, qty, cost, mrp, price, expiry: l.expiry };
      });
      const paid = toPaise(d.paid);
      if (paid === null || paid < 0)
        throw new Error("Paid now: enter an amount in rupees");
      return post<{ id: number; total: number }>("purchases", {
        supplier_id: d.supplier_id,
        bill_no: d.bill_no,
        paid,
        mode: d.mode,
        lines,
      });
    },
    onSuccess: (r) => {
      toast.success(`Stock added · ${money(r.total)}`);
      const byId = new Map((items.data ?? []).map((i) => [i.id, i]));
      const got = d.lines.flatMap((l) => {
        const it = byId.get(l.item_id);
        return it
          ? [
              {
                item: {
                  ...it,
                  price: toPaise(l.price) ?? it.price,
                  mrp: toPaise(l.mrp) ?? it.mrp,
                },
                copies: suggestedCopies(l.unit, toMilli(l.qty) ?? 0),
              },
            ]
          : [];
      });
      draft.set(EMPTY);
      void qc.invalidateQueries({ queryKey: ["items"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      void qc.invalidateQueries({ queryKey: ["purchases"] });
      if (got.length) setLabels(got);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <Card className="gap-4">
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_220px_auto] md:items-end">
          <FormField label="Supplier">
            {(id) =>
              suppliers.isPending ? (
                <Skeleton className="h-9" />
              ) : (
                <Select
                  value={d.supplier_id ? String(d.supplier_id) : ""}
                  onValueChange={(v) => update({ supplier_id: Number(v) })}
                >
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue
                      placeholder={
                        suppliers.data?.length
                          ? "Select supplier"
                          : "Add a supplier first"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {(suppliers.data ?? []).map((s) => (
                      <SelectItem key={s.id} value={String(s.id)}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )
            }
          </FormField>
          <Button variant="outline" onClick={() => setNewSupplier(true)}>
            <Plus /> Supplier
          </Button>
          <TextField
            label="Supplier bill no."
            value={d.bill_no}
            onChange={(v) => update({ bill_no: v })}
            maxLength={40}
          />
          <Button variant="outline" onClick={() => setNewItem(true)}>
            <PackagePlus /> New item
          </Button>
        </div>
        {items.isPending ? (
          <Skeleton className="h-12 rounded-xl" />
        ) : items.isError ? (
          <ErrorState error={items.error} retry={() => items.refetch()} />
        ) : (
          <ItemSearch
            items={items.data}
            onPick={add}
            placeholder="Scan or search the items on the supplier's bill"
          />
        )}
        {d.lines.length > 0 && !wide ? (
          <div className="flex flex-col gap-2">
            {d.lines.map((l, i) => (
              <div key={i} className="rounded-xl border p-3">
                <div className="mb-2 flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{l.name}</div>
                    <div className="text-muted-foreground text-xs">
                      per {l.unit}
                    </div>
                  </div>
                  <span className="tabular pt-0.5 font-semibold">
                    {amounts[i] === null ? "–" : money(amounts[i] ?? 0)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${l.name}`}
                    onClick={() =>
                      update({ lines: d.lines.filter((_, j) => j !== i) })
                    }
                  >
                    <X />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.4fr)]">
                  {LINE_FIELDS.map((k) => (
                    <label
                      key={k}
                      className="text-muted-foreground flex flex-col gap-1 text-xs"
                    >
                      {LINE_LABEL[k]}
                      {lineInput(l, i, k)}
                    </label>
                  ))}
                  <label className="text-muted-foreground col-span-2 flex flex-col gap-1 text-xs sm:col-span-1">
                    Expiry
                    <Input
                      type="date"
                      aria-label={`Expiry of ${l.name}`}
                      className="text-foreground h-8"
                      value={l.expiry}
                      onChange={(e) => setLine(i, { expiry: e.target.value })}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            {d.lines.length === 0 ? (
              <EmptyState
                icon={Truck}
                title="No items yet"
                hint="Add each item on the supplier's bill. Rates are per unit, including GST."
                className="py-10"
              />
            ) : (
              <Table className="min-w-[860px]">
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="pl-4">Item</TableHead>
                    <TableHead className="w-24 text-right">Qty</TableHead>
                    <TableHead className="w-28 text-right">Cost ₹</TableHead>
                    <TableHead className="w-28 text-right">MRP ₹</TableHead>
                    <TableHead className="w-28 text-right">
                      Sale rate ₹
                    </TableHead>
                    <TableHead className="w-40">Expiry</TableHead>
                    <TableHead className="w-28 text-right">Amount</TableHead>
                    <TableHead className="w-10 pr-3" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.lines.map((l, i) => (
                    <TableRow key={i}>
                      <TableCell className="pl-4">
                        <div className="font-medium">{l.name}</div>
                        <div className="text-muted-foreground text-xs">
                          per {l.unit}
                        </div>
                      </TableCell>
                      {LINE_FIELDS.map((k) => (
                        <TableCell key={k}>{lineInput(l, i, k)}</TableCell>
                      ))}
                      <TableCell>
                        <Input
                          type="date"
                          aria-label={`Expiry of ${l.name}`}
                          className="h-8"
                          value={l.expiry}
                          onChange={(e) =>
                            setLine(i, { expiry: e.target.value })
                          }
                        />
                      </TableCell>
                      <TableCell className="tabular text-right font-medium">
                        {amounts[i] === null ? "–" : money(amounts[i] ?? 0)}
                      </TableCell>
                      <TableCell className="pr-3">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${l.name}`}
                          onClick={() =>
                            update({ lines: d.lines.filter((_, j) => j !== i) })
                          }
                        >
                          <X />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}
        <div className="bg-muted/40 grid items-end gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-[1fr_180px_160px_auto]">
          <div className="self-center sm:col-span-2 lg:col-span-1">
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              Bill total
            </p>
            <p className="tabular text-3xl font-semibold tracking-tight">
              {money(total)}
            </p>
            <p className="text-muted-foreground text-xs">
              Rounded to the rupee; the rest goes on the supplier&apos;s
              account.
            </p>
          </div>
          <MoneyField
            label="Paid now ₹"
            value={d.paid}
            onChange={(v) => update({ paid: v })}
          />
          <FormField label="Paid by">
            {(id) => (
              <Select value={d.mode} onValueChange={(v) => update({ mode: v })}>
                <SelectTrigger id={id} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash from drawer</SelectItem>
                  <SelectItem value="upi">UPI</SelectItem>
                  <SelectItem value="bank">Bank</SelectItem>
                </SelectContent>
              </Select>
            )}
          </FormField>
          <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-1">
            <Button
              variant="ghost"
              disabled={!d.lines.length && !d.supplier_id}
              onClick={() => draft.set(EMPTY)}
            >
              Clear
            </Button>
            <Button
              onClick={() => save.mutate()}
              disabled={save.isPending || !d.lines.length}
            >
              {save.isPending && <Loader2 className="animate-spin" />} Save
              purchase
            </Button>
          </div>
        </div>
      </CardContent>
      <SupplierForm
        open={newSupplier}
        supplier={null}
        onClose={() => setNewSupplier(false)}
        onSaved={(id) => update({ supplier_id: id })}
      />
      <ItemForm
        open={newItem}
        item={null}
        categories={categories}
        onClose={() => setNewItem(false)}
        onSaved={(s) =>
          add({
            id: s.id,
            name: s.name,
            unit: s.unit,
            price: s.price,
            mrp: s.mrp,
            cost: 0,
          })
        }
      />
      <LabelDialog
        entries={labels}
        onClose={() => setLabels(null)}
        title="Print labels for the received items?"
        description="One label per pack for counted goods; change the numbers as needed."
      />
    </Card>
  );
}

function Suppliers() {
  const suppliers = useSuppliers();
  const [editing, setEditing] = useState<Supplier | null | "new">(null);
  const [ledger, setLedger] = useState<Party | null>(null);
  const payable = (suppliers.data ?? []).reduce(
    (a, s) => a + Math.max(0, s.balance),
    0,
  );
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row items-center justify-between border-b py-4">
        <div>
          <CardTitle>Suppliers</CardTitle>
          <p className="text-muted-foreground mt-1 text-sm">
            Total payable {money(payable)}
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <Plus /> New supplier
        </Button>
      </CardHeader>
      {suppliers.isPending ? (
        <TableSkeleton rows={3} />
      ) : suppliers.isError ? (
        <ErrorState error={suppliers.error} retry={() => suppliers.refetch()} />
      ) : suppliers.data.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No suppliers yet"
          hint="Add the distributors you buy from."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="pl-4">Name</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead className="hidden md:table-cell">GSTIN</TableHead>
              <TableHead className="text-right">Payable</TableHead>
              <TableHead className="pr-4 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {suppliers.data.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="pl-4 font-medium">{s.name}</TableCell>
                <TableCell className="text-muted-foreground">
                  {s.phone}
                </TableCell>
                <TableCell className="text-muted-foreground hidden font-mono text-xs md:table-cell">
                  {s.gstin}
                </TableCell>
                <TableCell
                  className={cn(
                    "tabular text-right font-medium",
                    s.balance > 0 && "text-destructive",
                  )}
                >
                  {money(s.balance)}
                </TableCell>
                <TableCell className="pr-4 text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setLedger(s)}
                    >
                      <BookOpen /> Ledger / Pay
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${s.name}`}
                      onClick={() => setEditing(s)}
                    >
                      <Pencil />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <SupplierForm
        open={editing !== null}
        supplier={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
      />
      <LedgerDialog
        kind="supplier"
        party={ledger}
        onClose={() => setLedger(null)}
      />
    </Card>
  );
}

function History() {
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["purchases"],
    queryFn: () => get<Purchase[]>("purchases"),
  });
  const [cancelling, setCancelling] = useState<Purchase | null>(null);
  const cancel = useMutation({
    mutationFn: (p: Purchase) => post(`purchases/${p.id}/cancel`),
    onSuccess: () => {
      toast.success("Purchase cancelled; stock and supplier account reversed");
      void qc.invalidateQueries({ queryKey: ["purchases"] });
      void qc.invalidateQueries({ queryKey: ["items"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Card className="gap-0 overflow-hidden py-0">
      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} retry={() => list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState icon={Truck} title="No purchases yet" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="pl-4">Date</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Bill no.</TableHead>
              <TableHead className="hidden lg:table-cell">Items</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="pr-4 text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((p) => (
              <TableRow key={p.id} className={cn(p.cancelled && "opacity-60")}>
                <TableCell className="text-muted-foreground pl-4 whitespace-nowrap">
                  {dateText(p.ts)}
                </TableCell>
                <TableCell className="font-medium">{p.supplier}</TableCell>
                <TableCell className="font-mono text-xs">
                  {p.bill_no || `P${p.id}`}
                </TableCell>
                <TableCell className="text-muted-foreground hidden max-w-96 truncate lg:table-cell">
                  {p.lines
                    .map((l) => `${l.name} ${qtyText(l.qty)} ${l.unit}`)
                    .join(", ")}
                </TableCell>
                <TableCell className="tabular text-right font-medium">
                  {money(p.total)}
                </TableCell>
                <TableCell className="tabular text-muted-foreground text-right">
                  {money(p.paid)}
                </TableCell>
                <TableCell className="pr-4 text-right">
                  {p.cancelled ? (
                    <Badge variant="secondary">Cancelled</Badge>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setCancelling(p)}
                    >
                      Cancel
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <AlertDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Cancel purchase {cancelling?.bill_no || `P${cancelling?.id}`}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The received stock is taken back out and the supplier&apos;s
              account is reversed. Use this for a wrong entry.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => cancelling && cancel.mutate(cancelling)}
            >
              Cancel purchase
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
