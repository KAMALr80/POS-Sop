"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Loader2, Trash2, X } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ItemSearch } from "@/components/item-search";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorText, post } from "@/lib/api";
import { localStore } from "@/lib/client";
import { qtyText, toMilli } from "@/lib/money";
import { useItems } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Counted quantity as typed, by item id. Kept in this browser so a long count survives a refresh. */
const counts = localStore<Record<string, string>>("pos_count", {});

export default function StocktakePage() {
  const qc = useQueryClient();
  const items = useItems();
  const map = useSyncExternalStore(counts.subscribe, counts.get, counts.server);
  const [confirm, setConfirm] = useState(false);
  const byId = useMemo(() => new Map((items.data ?? []).map((i) => [String(i.id), i])), [items.data]);
  const rows = Object.entries(map).flatMap(([id, text]) => {
    const it = byId.get(id);
    if (!it) return [];
    const m = toMilli(text);
    return [{ id, it, text, m, diff: m === null ? null : m - it.stock }];
  });
  const bad = rows.some((r) => r.m === null || r.m < 0);
  const changes = rows.filter((r) => r.diff !== null && r.diff !== 0).length;

  const add = (id: number) => {
    const cur = counts.get();
    const m = toMilli(cur[id] ?? "0") ?? 0;
    counts.set({ ...cur, [id]: qtyText(m + 1000) });
  };
  const apply = useMutation({
    mutationFn: () => {
      const body: Record<string, number> = {};
      for (const r of rows) {
        if (r.m === null || r.m < 0) throw new Error(`${r.it.name}: enter the counted quantity`);
        body[r.id] = r.m;
      }
      return post<{ counted: number; changed: number }>("stocktake", { counts: body });
    },
    onSuccess: (r) => {
      toast.success(`${r.counted} counted, ${r.changed} corrected`);
      counts.set({});
      setConfirm(false);
      void qc.invalidateQueries({ queryKey: ["items"] });
    },
    onError: (e) => {
      setConfirm(false);
      toast.error(errorText(e));
    },
  });

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Stock take"
        description="Count the shelf: every scan adds one. Only the items listed here change."
        actions={
          <>
            <Button variant="outline" disabled={!rows.length} onClick={() => counts.set({})}>
              <Trash2 /> Clear
            </Button>
            <Button disabled={!rows.length || bad} onClick={() => setConfirm(true)}>
              <ClipboardCheck /> Apply count
            </Button>
          </>
        }
      />
      <Alert>
        <AlertDescription>
          Type the weighed quantity for loose goods. Avoid billing the items being counted until you apply the count.
        </AlertDescription>
      </Alert>
      {items.isPending ? (
        <Skeleton className="h-12 rounded-xl" />
      ) : items.isError ? (
        <Card>
          <ErrorState error={items.error} retry={() => items.refetch()} />
        </Card>
      ) : (
        <ItemSearch items={items.data} onPick={(it) => add(it.id)} autoFocus placeholder="Scan each pack, or search an item" />
      )}
      <Card className="gap-0 overflow-hidden py-0">
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title="Nothing counted yet" hint="Scan the first pack to start." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="pl-4">Item</TableHead>
                <TableHead className="text-right">System stock</TableHead>
                <TableHead className="w-32 text-right">Counted</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-4">
                    <div className="font-medium">{r.it.name}</div>
                    <div className="text-muted-foreground font-mono text-xs">{r.it.barcode}</div>
                  </TableCell>
                  <TableCell className="tabular text-muted-foreground text-right">
                    {qtyText(r.it.stock)} {r.it.unit}
                  </TableCell>
                  <TableCell>
                    <Input
                      aria-label={`Counted ${r.it.name}`}
                      inputMode="decimal"
                      className={cn("tabular h-8 text-right", (r.m === null || r.m < 0) && "border-destructive")}
                      value={r.text}
                      onChange={(e) => counts.set({ ...counts.get(), [r.id]: e.target.value })}
                    />
                  </TableCell>
                  <TableCell
                    className={cn("tabular text-right font-medium", r.diff && r.diff < 0 && "text-destructive", r.diff && r.diff > 0 && "text-success")}
                  >
                    {r.diff === null ? "–" : r.diff === 0 ? <span className="text-muted-foreground font-normal">matches</span> : `${r.diff > 0 ? "+" : ""}${qtyText(r.diff)}`}
                  </TableCell>
                  <TableCell className="pr-4">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${r.it.name}`}
                      onClick={() => {
                        const next = { ...counts.get() };
                        delete next[r.id];
                        counts.set(next);
                      }}
                    >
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
            {rows.length} counted · {changes} will change
          </p>
        )}
      </Card>
      <AlertDialog open={confirm} onOpenChange={(o) => !apply.isPending && setConfirm(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace system stock with your count?</AlertDialogTitle>
            <AlertDialogDescription>
              {changes} of {rows.length} items will change. Each change is written to the stock history and the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={apply.isPending}>Cancel</AlertDialogCancel>
            <Button onClick={() => apply.mutate()} disabled={apply.isPending}>
              {apply.isPending && <Loader2 className="animate-spin" />} Apply count
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
