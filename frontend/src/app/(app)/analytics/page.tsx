"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { PackageX, Users } from "lucide-react";
import { useState } from "react";
import { ChartCard, Columns, hourSpan, hourText, PairedColumns, RankedBars } from "@/components/charts";
import { DateRange, type Range } from "@/components/date-range";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { get } from "@/lib/api";
import { money, moneyShort, monthStart, qtyText, today } from "@/lib/money";
import type { Analytics, NamedAmount } from "@/lib/types";
import { cn } from "@/lib/utils";

const monthText = (ym: string, long = false) =>
  new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", {
    month: long ? "long" : "short",
    year: long ? "numeric" : "2-digit",
  });
const margin = (x: NamedAmount) => (x.amount > 0 ? `${Math.round((x.profit / x.amount) * 100)}%` : "–");

function GroupTable({ rows, name }: { rows: NamedAmount[]; name: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{name}</TableHead>
          <TableHead className="text-right">Sales</TableHead>
          <TableHead className="text-right">Profit</TableHead>
          <TableHead className="text-right">Margin</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((x) => (
          <TableRow key={x.name}>
            <TableCell className="font-medium">{groupName(x.name, name)}</TableCell>
            <TableCell className="tabular text-right">{money(x.amount)}</TableCell>
            <TableCell className={cn("tabular text-right", x.profit < 0 && "text-destructive")}>{money(x.profit)}</TableCell>
            <TableCell className="tabular text-muted-foreground text-right">{margin(x)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The API groups items without a category or brand under "(none)". */
const groupName = (n: string, kind: string) => (n === "(none)" ? `No ${kind.toLowerCase()}` : n);

const ranked = (rows: NamedAmount[], kind: string) =>
  rows.map((x) => ({
    key: x.name,
    name: groupName(x.name, kind),
    value: x.amount,
    valueText: moneyShort(x.amount),
    details: [
      { label: "profit", value: moneyShort(x.profit) },
      { label: "margin", value: margin(x) },
    ],
  }));

export default function AnalyticsPage() {
  const [range, setRange] = useState<Range>({
    from: monthStart(),
    to: today(),
  });
  const q = useQuery({
    queryKey: ["analytics", range],
    queryFn: () => get<Analytics>(`reports/analytics?from=${range.from}&to=${range.to}`),
    placeholderData: keepPreviousData,
  });
  const a = q.data;
  const deadValue = a ? a.dead.reduce((s, x) => s + x.value, 0) : 0;

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader title="Analytics" description="What sells, when, and to whom. Sales are net of returns; profit is sales minus cost." />
      <DateRange value={range} onChange={setRange} />
      {q.isError && !a ? (
        <Card>
          <ErrorState error={q.error} retry={() => q.refetch()} />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Sales by category"
              description="Hover a row for profit and margin"
              query={q}
              empty={!!a && a.categories.length === 0}
              emptyText="No sales in these dates"
              table={() => <GroupTable rows={a!.categories} name="Category" />}
            >
              {() => <RankedBars label="Sales by category" rows={ranked(a!.categories, "Category")} />}
            </ChartCard>
            <ChartCard
              title="Sales by brand"
              description="Hover a row for profit and margin"
              query={q}
              empty={!!a && a.brands.length === 0}
              emptyText="No sales in these dates"
              table={() => <GroupTable rows={a!.brands} name="Brand" />}
            >
              {() => <RankedBars label="Sales by brand" rows={ranked(a!.brands.slice(0, 12), "Brand")} />}
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Busiest hours"
              description="Sales by time of day in these dates"
              query={q}
              empty={!!a && a.hours.length === 0}
              emptyText="No sales in these dates"
              table={() => (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Hour</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Sales</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {a!.hours.map((h) => (
                      <TableRow key={h.hour}>
                        <TableCell>
                          {hourText(h.hour)} – {hourText((h.hour + 1) % 24)}
                        </TableCell>
                        <TableCell className="tabular text-right">{h.bills}</TableCell>
                        <TableCell className="tabular text-right">{money(h.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            >
              {() => (
                <Columns
                  data={hourSpan(a!.hours)}
                  x="hour"
                  y="amount"
                  label="Sales by hour"
                  height={260}
                  xTick={(v) => hourText(Number(v))}
                  tip={(h) => ({
                    title: `${hourText(h.hour)} – ${hourText((h.hour + 1) % 24)}`,
                    rows: [
                      { label: "sales", value: money(h.amount) },
                      {
                        label: h.bills === 1 ? "bill" : "bills",
                        value: String(h.bills),
                      },
                    ],
                  })}
                />
              )}
            </ChartCard>
            <ChartCard
              title="Month by month"
              description="Last 12 months with sales, whatever dates are chosen above"
              query={q}
              empty={!!a && a.months.length === 0}
              emptyText="No sales yet"
              table={() => (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Month</TableHead>
                      <TableHead className="text-right">Sales</TableHead>
                      <TableHead className="text-right">Profit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {a!.months.map((m) => (
                      <TableRow key={m.month}>
                        <TableCell>{monthText(m.month, true)}</TableCell>
                        <TableCell className="tabular text-right">{money(m.amount)}</TableCell>
                        <TableCell className="tabular text-right">{money(m.profit)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            >
              {() => (
                <PairedColumns
                  data={[...a!.months].reverse()}
                  x="month"
                  series={[
                    { key: "amount", label: "Sales" },
                    { key: "profit", label: "Profit" },
                  ]}
                  xTick={(v) => monthText(String(v))}
                  tip={(m) => ({
                    title: monthText(m.month, true),
                    rows: [
                      {
                        label: "sales",
                        value: money(m.amount),
                        color: "var(--series-1)",
                      },
                      {
                        label: "profit",
                        value: money(m.profit),
                        color: "var(--series-2)",
                      },
                    ],
                  })}
                />
              )}
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="gap-3">
              <CardHeader>
                <CardTitle className="text-base">Top customers</CardTitle>
                <CardDescription>Customers named on bills, by sales in these dates</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {q.isPending ? (
                  <TableSkeleton rows={5} cols={4} />
                ) : !a || a.customers.length === 0 ? (
                  <EmptyState icon={Users} title="No bills with a customer in these dates" className="py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Customer</TableHead>
                        <TableHead>Mobile</TableHead>
                        <TableHead className="text-right">Bills</TableHead>
                        <TableHead className="text-right">Sales</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {a.customers.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="font-medium">{c.name}</TableCell>
                          <TableCell className="text-muted-foreground">{c.phone}</TableCell>
                          <TableCell className="tabular text-right">{c.bills}</TableCell>
                          <TableCell className="tabular text-right">{money(c.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            <Card className="gap-3">
              <CardHeader>
                <CardTitle className="text-base">Not sold in 60 days</CardTitle>
                <CardDescription>
                  {a && a.dead.length > 0
                    ? `${moneyShort(deadValue)} of stock at cost is sitting on the shelf`
                    : "Items in stock with no sale in the last 60 days"}
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {q.isPending ? (
                  <TableSkeleton rows={5} cols={3} />
                ) : !a || a.dead.length === 0 ? (
                  <EmptyState icon={PackageX} title="Everything in stock has sold recently" className="py-8" />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead className="text-right">Stock</TableHead>
                        <TableHead className="text-right">Value at cost</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {a.dead.map((x) => (
                        <TableRow key={x.id}>
                          <TableCell className="font-medium">{x.name}</TableCell>
                          <TableCell className="tabular text-right">
                            {qtyText(x.stock)} {x.unit}
                          </TableCell>
                          <TableCell className="tabular text-right">{money(x.value)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
