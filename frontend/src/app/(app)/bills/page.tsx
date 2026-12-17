"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Receipt as ReceiptIcon, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ReceiptDialog } from "@/components/billing/receipt-dialog";
import { ReturnDialog } from "@/components/billing/return-dialog";
import { DateRange, type Range } from "@/components/date-range";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorText, get } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { downloadCsv } from "@/lib/csv";
import { money, today, when } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Sale, SaleRow } from "@/lib/types";

const PAY = [
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["card", "Card"],
  ["credit", "Credit"],
] as const;

export default function BillsPage() {
  const { isOwner } = useAuth();
  const qc = useQueryClient();
  const [range, setRange] = useState<Range>({ from: today(), to: today() });
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Sale | null>(null);
  const [returning, setReturning] = useState<Sale | null>(null);
  const sales = useQuery({
    queryKey: ["sales", range, search],
    queryFn: () => get<SaleRow[]>(`sales?from=${range.from}&to=${range.to}&q=${encodeURIComponent(search)}`),
    placeholderData: keepPreviousData,
  });
  const sum = useMemo(() => {
    const rows = sales.data ?? [];
    return {
      total: rows.reduce((a, r) => a + r.total, 0),
      returned: rows.reduce((a, r) => a + r.returned, 0),
    };
  }, [sales.data]);

  const openBill = async (id: number) => {
    try {
      setOpen(await get<Sale>(`sales/${id}`));
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Bills"
        description={search ? `Search results for “${search}”` : "Every bill in the period. Open one to reprint it or take a return."}
        actions={
          <Button
            variant="outline"
            disabled={!sales.data?.length}
            onClick={() =>
              downloadCsv(
                `sales-${range.from}-${range.to}.csv`,
                ["Bill", "Time", "Customer", "Counter", "Cashier", "Total", "Return", "Cash", "UPI", "Card", "Credit"],
                (sales.data ?? []).map((v) => [v.invoice_no, v.ts, v.cust_name, v.counter, v.cashier, v.total / 100, v.returned / 100, v.cash / 100, v.upi / 100, v.card / 100, v.credit / 100]),
              )
            }
          >
            <Download /> CSV
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <DateRange value={range} onChange={(r) => { setRange(r); setSearch(""); setQ(""); }} />
        <form
          className="relative ml-auto w-full sm:w-72"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q.trim());
          }}
        >
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input className="h-9 pl-9" placeholder="Bill no. or customer, Enter" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setSearch(""); }} />
        </form>
      </div>
      <Card className="gap-0 overflow-hidden py-0 max-md:rounded-2xl">
        {sales.isPending ? (
          <TableSkeleton />
        ) : sales.isError ? (
          <ErrorState error={sales.error} retry={() => sales.refetch()} />
        ) : sales.data.length === 0 ? (
          <EmptyState icon={ReceiptIcon} title="No bills" hint={search ? "Nothing matches that search." : "No bill was made in this period."} />
        ) : (
          <>
          {/* phones: one tappable row per bill */}
          <ul className="divide-y md:hidden">
            {sales.data.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => void openBill(s.id)} className="active:bg-muted/70 flex w-full items-center gap-3 px-4 py-3 text-left transition-colors">
                  <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-xl">
                    <ReceiptIcon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate font-medium", !s.cust_name && "text-muted-foreground")}>{s.cust_name || "Walk-in"}</span>
                      <span className="tabular shrink-0 font-semibold">{money(s.total)}</span>
                    </span>
                    <span className="text-muted-foreground mt-1 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate">
                        <span className="font-mono">{s.invoice_no}</span> · {when(s.ts)}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {s.returned > 0 && <span className="text-destructive tabular">−{money(s.returned)}</span>}
                        {PAY.filter(([k]) => s[k] > 0).map(([k, label]) => (
                          <Badge key={k} variant={k === "credit" ? "destructive" : "secondary"} className="h-4 px-1.5 text-[10px] font-normal">
                            {label}
                          </Badge>
                        ))}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
            <li className="bg-muted/40 flex items-center justify-between px-4 py-3 text-sm font-medium">
              <span>
                {sales.data.length} bill{sales.data.length === 1 ? "" : "s"}
              </span>
              <span className="tabular">{money(sum.total)}</span>
            </li>
          </ul>
          <div className="max-md:hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="pl-4">Bill</TableHead>
                <TableHead>Time</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead className="hidden lg:table-cell">Counter / cashier</TableHead>
                <TableHead className="hidden md:table-cell">Paid by</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="pr-4 text-right">Returned</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sales.data.map((s) => (
                <TableRow key={s.id} className="cursor-pointer" onClick={() => void openBill(s.id)}>
                  <TableCell className="pl-4 font-mono text-[13px] font-medium">{s.invoice_no}</TableCell>
                  <TableCell className="text-muted-foreground">{when(s.ts)}</TableCell>
                  <TableCell>{s.cust_name || <span className="text-muted-foreground">Walk-in</span>}</TableCell>
                  <TableCell className="text-muted-foreground hidden lg:table-cell">
                    {s.counter} · {s.cashier}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {PAY.filter(([k]) => s[k] > 0).map(([k, label]) => (
                        <Badge key={k} variant={k === "credit" ? "destructive" : "secondary"} className="font-normal">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="tabular text-right font-medium">{money(s.total)}</TableCell>
                  <TableCell className="tabular text-destructive pr-4 text-right">{s.returned ? money(s.returned) : ""}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="pl-4" colSpan={3}>
                  {sales.data.length} bill{sales.data.length === 1 ? "" : "s"}
                  {sales.data.length >= 500 && " (first 500: use a shorter period)"}
                </TableCell>
                <TableCell className="hidden lg:table-cell" />
                <TableCell className="hidden md:table-cell" />
                <TableCell className="tabular text-right">{money(sum.total)}</TableCell>
                <TableCell className="tabular text-destructive pr-4 text-right">{sum.returned ? money(sum.returned) : ""}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
          </div>
          </>
        )}
      </Card>
      <ReceiptDialog sale={open} onClose={() => setOpen(null)} onReturn={isOwner ? (s) => { setOpen(null); setReturning(s); } : undefined} />
      <ReturnDialog
        sale={returning}
        onClose={() => setReturning(null)}
        onDone={async () => {
          const id = returning?.id;
          setReturning(null);
          await qc.invalidateQueries({ queryKey: ["sales"] });
          if (id) void openBill(id);
        }}
      />
    </div>
  );
}
