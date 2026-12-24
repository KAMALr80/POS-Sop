"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Check, FileSpreadsheet, Loader2, PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorText, get, post } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { dateText, money, qtyText, today, daysText } from "@/lib/money";
import type { ExpiringRow, ReorderRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const daysUntil = (ymd: string) => Math.round((new Date(ymd + "T00:00:00").getTime() - new Date(today() + "T00:00:00").getTime()) / 86_400_000);

export default function AlertsPage() {
  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader title="Reorder & expiry" description="What to buy before it runs out, and stock to check before it expires." />
      <Reorder />
      <Expiring />
    </div>
  );
}

function Reorder() {
  const q = useQuery({
    queryKey: ["reorder"],
    queryFn: () => get<ReorderRow[]>("reorder"),
  });
  const list = q.data ?? [];
  const cost = list.reduce((a, r) => a + r.cost, 0);
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Reorder suggestions</CardTitle>
        <CardDescription>
          From the last 30 days of sales: items below their minimum or running out within a week. The order covers about 15 days.
        </CardDescription>
        {list.length > 0 && (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `order-${today()}.csv`,
                  ["Item", "Qty", "Unit", "Estimated cost"],
                  list.filter((r) => r.order).map((r) => [r.name, qtyText(r.order), r.unit, (r.cost / 100).toFixed(2)]),
                )
              }
            >
              <FileSpreadsheet /> Order list CSV
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="overflow-x-auto">
        {q.isPending ? (
          <TableSkeleton rows={5} cols={6} />
        ) : q.isError ? (
          <ErrorState error={q.error} retry={() => q.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState icon={PackageCheck} title="Nothing needs reordering" hint="Every item has more than a week of stock at the current rate of sale." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="text-right">Sold per day</TableHead>
                <TableHead className="text-right">Runs out in</TableHead>
                <TableHead className="text-right">Order</TableHead>
                <TableHead className="text-right">Estimated cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className="font-medium">{r.name}</div>
                    {r.min_stock > 0 && (
                      <div className="text-muted-foreground text-xs">
                        Minimum {qtyText(r.min_stock)} {r.unit}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className={cn("tabular text-right", r.stock <= r.min_stock && "text-destructive font-medium")}>
                    {qtyText(r.stock)} {r.unit}
                  </TableCell>
                  <TableCell className="tabular text-muted-foreground text-right">
                    {r.per_day
                      ? (r.per_day / 1000).toLocaleString("en-IN", {
                          maximumFractionDigits: 1,
                        })
                      : "–"}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.stock <= 0 ? (
                      <Badge variant="destructive">Out of stock</Badge>
                    ) : r.days_left === null ? (
                      <span className="text-muted-foreground">No recent sales</span>
                    ) : (
                      <Badge variant={r.days_left < 3 ? "destructive" : "secondary"}>{daysText(r.days_left)}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold">{r.order ? `${qtyText(r.order)} ${r.unit}` : "–"}</TableCell>
                  <TableCell className="tabular text-right">{money(r.cost)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="text-muted-foreground text-right">
                  Estimated total at last cost
                </TableCell>
                <TableCell className="tabular text-right font-semibold">{money(cost)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function Expiring() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["expiring"],
    queryFn: () => get<ExpiringRow[]>("expiring"),
  });
  const clear = useMutation({
    mutationFn: (e: ExpiringRow) => post(`expiring/${e.id}/clear`, {}),
    onSuccess: async (_, e) => {
      toast.success(`${e.name} (${dateText(e.expiry)}) marked as checked`);
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["expiring"] });
    },
    onError: (err) => toast.error(errorText(err)),
  });
  const list = q.data ?? [];
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Expiring in the next 30 days</CardTitle>
        <CardDescription>
          Lots entered with an expiry date on a purchase. Stock is not tracked per lot: check the shelf, remove what has expired (Stock & history in Inventory),
          then mark the lot as checked.
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        {q.isPending ? (
          <TableSkeleton rows={4} cols={6} />
        ) : q.isError ? (
          <ErrorState error={q.error} retry={() => q.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState icon={CalendarClock} title="No lot is close to expiry" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Expiry</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="text-right">Stock now</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((e) => {
                const left = daysUntil(e.expiry);
                const busy = clear.isPending && clear.variables?.id === e.id;
                return (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.name}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="whitespace-nowrap">{dateText(e.expiry)}</span>
                        <Badge variant={left < 0 ? "destructive" : left <= 7 ? "outline" : "secondary"}>{left < 0 ? "Expired" : daysText(left)}</Badge>
                      </div>
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {qtyText(e.qty)} {e.unit}
                    </TableCell>
                    <TableCell className="tabular text-right">
                      {qtyText(e.stock)} {e.unit}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{e.supplier}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => clear.mutate(e)}
                        aria-label={`Mark ${e.name} expiring ${dateText(e.expiry)} as checked`}
                      >
                        {busy ? <Loader2 className="animate-spin" /> : <Check />} Checked
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
