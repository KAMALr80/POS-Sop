"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, WalletCards } from "lucide-react";
import { useMemo, useState } from "react";
import { DateRange, type Range } from "@/components/date-range";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { get } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { money, today, when } from "@/lib/money";
import type { DaybookEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

const MODES = ["cash", "upi", "card", "bank"] as const;
const SHOWN = 1000;

export default function DaybookPage() {
  const [range, setRange] = useState<Range>({ from: today(), to: today() });
  const [mode, setMode] = useState("all");
  const q = useQuery({
    queryKey: ["daybook", range],
    queryFn: () => get<{ entries: DaybookEntry[]; totals: Record<string, number> }>(`reports/daybook?from=${range.from}&to=${range.to}`),
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  const rows = useMemo(() => (d ? d.entries.filter((e) => mode === "all" || e.mode === mode) : []), [d, mode]);
  const inOut = useMemo(
    () => rows.reduce((a, e) => (e.amount >= 0 ? { ...a, in: a.in + e.amount } : { ...a, out: a.out - e.amount }), { in: 0, out: 0 }),
    [rows],
  );

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Day book"
        description="Every payment in and out: sales, refunds, credit collected, supplier payments and expenses."
        actions={
          <Button
            variant="outline"
            disabled={!rows.length}
            onClick={() =>
              downloadCsv(
                `daybook-${range.from}-${range.to}.csv`,
                ["Time", "Type", "Mode", "Reference", "Amount"],
                rows.map((e) => [e.ts, e.kind, e.mode, e.ref, (e.amount / 100).toFixed(2)]),
              )
            }
          >
            <FileSpreadsheet /> Export CSV
          </Button>
        }
      />
      <DateRange value={range} onChange={setRange} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {MODES.map((m) => {
          const v = d?.totals[m] ?? 0;
          return <StatTile key={m} label={`${m.toUpperCase()} net`} value={d ? money(v) : null} tone={v < 0 ? "bad" : undefined} sub="In minus out" />;
        })}
      </div>

      <Card className={cn("gap-0 overflow-hidden py-0 transition-opacity", q.isPlaceholderData && "opacity-60")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <ToggleGroup type="single" variant="outline" size="sm" value={mode} onValueChange={(v) => v && setMode(v)} aria-label="Payment type">
            {["all", ...MODES].map((m) => (
              <ToggleGroupItem key={m} value={m} className="px-3 capitalize">
                {m === "all" ? "All" : m.toUpperCase()}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {d && (
            <p className="text-muted-foreground text-sm">
              In <span className="text-success tabular font-medium">{money(inOut.in)}</span> · Out{" "}
              <span className="text-destructive tabular font-medium">{money(inOut.out)}</span> · {rows.length} entries
            </p>
          )}
        </div>
        {q.isPending ? (
          <TableSkeleton rows={8} cols={5} />
        ) : q.isError ? (
          <ErrorState error={q.error} retry={() => q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={WalletCards} title="No payments in these dates" hint="Pick other dates, or another payment type." />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="pl-4">Time</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead className="pr-4 text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, SHOWN).map((e, i) => (
                  <TableRow key={i}>
                    <TableCell className="text-muted-foreground pl-4 whitespace-nowrap">
                      {when(e.ts, range.from.slice(0, 4) !== range.to.slice(0, 4))}
                    </TableCell>
                    <TableCell className="font-medium">{e.kind}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="uppercase">
                        {e.mode}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-72 truncate font-mono text-xs" title={e.ref}>
                      {e.ref}
                    </TableCell>
                    <TableCell className={cn("tabular pr-4 text-right font-medium", e.amount < 0 ? "text-destructive" : "text-success")}>
                      {e.amount > 0 ? "+" : ""}
                      {money(e.amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length > SHOWN && (
              <p className="text-muted-foreground border-t px-4 py-3 text-sm">
                Showing the latest {SHOWN} of {rows.length}. Export the CSV for all of them.
              </p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
