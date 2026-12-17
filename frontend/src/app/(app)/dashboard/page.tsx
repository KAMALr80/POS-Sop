"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, PackageCheck, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { ChartCard, Columns, hourSpan, hourText, RankedBars, SERIES, SplitBar } from "@/components/charts";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { get } from "@/lib/api";
import { localStore } from "@/lib/client";
import { dateText, money, moneyShort, qtyText, today, when, daysText } from "@/lib/money";
import type { Dashboard, PayMix } from "@/lib/types";
import { cn } from "@/lib/utils";

const PERIOD = localStore<string>("pos_dash_days", "14");
const PAY: { key: keyof PayMix; label: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "upi", label: "UPI" },
  { key: "card", label: "Card" },
  { key: "credit", label: "Credit (khata)" },
];
const dayShort = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
const dayLong = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

function daysUntil(ymd: string): number {
  return Math.round((new Date(ymd + "T00:00:00").getTime() - new Date(today() + "T00:00:00").getTime()) / 86_400_000);
}

export default function DashboardPage() {
  const router = useRouter();
  const stored = useSyncExternalStore(PERIOD.subscribe, PERIOD.get, PERIOD.server);
  const days = ["7", "14", "30"].includes(stored) ? stored : "14";
  const q = useQuery({
    queryKey: ["dashboard", days],
    queryFn: () => get<Dashboard>(`dashboard?days=${days}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const d = q.data;
  const period = `last ${days} days`;

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Dashboard"
        description="How the shop is doing today and over recent days. Updates every minute."
        actions={
          <ToggleGroup type="single" variant="outline" size="sm" value={days} onValueChange={(v) => v && PERIOD.set(v)} aria-label="Period for the charts">
            {["7", "14", "30"].map((n) => (
              <ToggleGroupItem key={n} value={n} className="px-3">
                {n} days
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        }
      />

      {q.isError && !d ? (
        <Card>
          <ErrorState error={q.error} retry={() => q.refetch()} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
            <TodayCard d={d} />
            <StatTile
              label="Today's profit (estimate)"
              value={d ? moneyShort(d.today_profit) : null}
              tone={d && d.today_profit < 0 ? "bad" : undefined}
              sub="Sales minus cost of goods"
            />
            <StatTile
              label="To collect from customers"
              value={d ? moneyShort(d.receivable) : null}
              tone={d && d.receivable > 0 ? "bad" : undefined}
              sub="Credit (khata) still unpaid"
              action={{
                label: "Customers",
                onClick: () => router.push("/customers"),
              }}
            />
            <StatTile
              label="Items to reorder"
              value={d ? String(d.reorder) : null}
              tone={d && d.reorder > 0 ? "bad" : undefined}
              sub="Low, or runs out within a week"
              action={{ label: "View", onClick: () => router.push("/alerts") }}
            />
            <StatTile
              label="Lots expiring in 30 days"
              value={d ? String(d.expiring) : null}
              tone={d && d.expiring > 0 ? "bad" : undefined}
              sub="Check the shelf"
              action={{ label: "View", onClick: () => router.push("/alerts") }}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <ChartCard
              className="lg:col-span-2"
              title={`Sales, ${period}`}
              description={
                d ? (
                  <>
                    {moneyShort(d.period_total)} from {d.period_bills} bills · average bill {moneyShort(d.average_bill)} · net of returns
                  </>
                ) : (
                  "Net of returns"
                )
              }
              query={q}
              empty={!!d && d.days.every((x) => x.total === 0)}
              emptyText="No sales in these days yet"
              table={() => (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Day</TableHead>
                      <TableHead className="text-right">Bills</TableHead>
                      <TableHead className="text-right">Sales</TableHead>
                      <TableHead className="text-right">Profit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...(d?.days ?? [])].reverse().map((x) => (
                      <TableRow key={x.date}>
                        <TableCell>{dayLong(x.date)}</TableCell>
                        <TableCell className="tabular text-right">{x.bills}</TableCell>
                        <TableCell className="tabular text-right font-medium">{money(x.total)}</TableCell>
                        <TableCell className="tabular text-right">{money(x.profit)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            >
              {() => (
                <Columns
                  data={d!.days}
                  x="date"
                  y="total"
                  label="Sales per day"
                  xTick={(v) => dayShort(String(v))}
                  average={{
                    value: Math.round(d!.period_total / d!.days_count),
                    label: "Avg",
                  }}
                  tip={(x) => ({
                    title: dayLong(x.date),
                    rows: [
                      { label: "sales", value: money(x.total) },
                      {
                        label: x.bills === 1 ? "bill" : "bills",
                        value: String(x.bills),
                      },
                      { label: "profit", value: money(x.profit) },
                    ],
                  })}
                />
              )}
            </ChartCard>

            <ChartCard
              title="How customers paid"
              description={`Bills, ${period}`}
              query={q}
              empty={!!d && PAY.every((p) => !d.payment_mix[p.key])}
              emptyText="No bills in these days yet"
            >
              {() => (
                <SplitBar
                  parts={PAY.map((p, i) => ({
                    key: p.key,
                    label: p.label,
                    value: d!.payment_mix[p.key],
                    color: SERIES[i],
                  }))}
                  format={moneyShort}
                />
              )}
            </ChartCard>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <ChartCard
              title="Sales by category"
              description={`Net of returns, ${period}`}
              query={q}
              empty={!!d && d.categories.length === 0}
              emptyText="No sales in these days yet"
            >
              {() => (
                <RankedBars
                  label="Sales by category"
                  rows={d!.categories.map((c) => ({
                    key: c.name,
                    name: c.name,
                    value: c.amount,
                    valueText: moneyShort(c.amount),
                    details: [{ label: "profit", value: moneyShort(c.profit) }],
                  }))}
                />
              )}
            </ChartCard>

            <ChartCard
              title="Busiest hours"
              description={`Sales by time of day, ${period}`}
              query={q}
              empty={!!d && d.hours.length === 0}
              emptyText="No sales in these days yet"
              table={() => <HoursTable rows={d!.hours} />}
            >
              {() => (
                <Columns
                  data={hourSpan(d!.hours)}
                  x="hour"
                  y="amount"
                  label="Sales by hour"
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
              title="Top items"
              description={`By sales, ${period}`}
              query={q}
              empty={!!d && d.top_items.length === 0}
              emptyText="No sales in these days yet"
              className="md:col-span-2 xl:col-span-1"
            >
              {() => (
                <RankedBars
                  label="Top items by sales"
                  rows={d!.top_items.map((t) => ({
                    key: t.item_id ?? t.name,
                    name: t.name,
                    value: t.amount,
                    valueText: moneyShort(t.amount),
                    details: [
                      { label: t.unit, value: qtyText(t.qty) },
                      { label: "profit", value: moneyShort(t.profit) },
                    ],
                  }))}
                />
              )}
            </ChartCard>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <LowStockCard d={d} pending={q.isPending} />
            <ExpiryCard d={d} pending={q.isPending} />
            <RegistersCard d={d} pending={q.isPending} />
          </div>
        </>
      )}
    </div>
  );
}

/** The one number the dashboard leads with: today's sales, against yesterday, with today's payments. */
function TodayCard({ d }: { d?: Dashboard }) {
  const diff = d ? d.today - d.yesterday : 0;
  const pct = d && d.yesterday > 0 ? Math.round((diff / d.yesterday) * 100) : null;
  const up = diff >= 0;
  return (
    <Card className="col-span-2 gap-4 max-md:rounded-2xl xl:row-span-2">
      <CardHeader>
        <CardDescription className="font-medium">Today&apos;s sales</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" asChild>
            <Link href="/billing">
              New bill <ArrowRight />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {d ? (
          <div>
            <p className="text-5xl font-semibold tracking-tight">{moneyShort(d.today)}</p>
            <p className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {pct !== null && diff !== 0 ? (
                <span className={cn("inline-flex items-center gap-0.5 font-medium", up ? "text-success" : "text-destructive")}>
                  {up ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                  {Math.abs(pct)}% {up ? "more" : "less"} than yesterday
                </span>
              ) : null}
              <span>
                Yesterday {moneyShort(d.yesterday)} · {d.payments.bills} {d.payments.bills === 1 ? "bill" : "bills"} today
              </span>
            </p>
          </div>
        ) : (
          <div>
            <Skeleton className="h-12 w-48" />
            <Skeleton className="mt-3 h-4 w-64" />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PAY.map((p, i) => (
            <div key={p.key} className="bg-muted/50 rounded-lg px-3 py-2.5">
              <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <span className="size-2 rounded-[2px]" style={{ background: SERIES[i] }} />
                {p.label}
              </p>
              {d ? <p className="tabular mt-0.5 font-semibold">{moneyShort(d.payments[p.key])}</p> : <Skeleton className="mt-1 h-5 w-16" />}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function HoursTable({ rows }: { rows: Dashboard["hours"] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Hour</TableHead>
          <TableHead className="text-right">Bills</TableHead>
          <TableHead className="text-right">Sales</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((h) => (
          <TableRow key={h.hour}>
            <TableCell>
              {hourText(h.hour)} – {hourText((h.hour + 1) % 24)}
            </TableCell>
            <TableCell className="tabular text-right">{h.bills}</TableCell>
            <TableCell className="tabular text-right font-medium">{money(h.amount)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ListCard({
  title,
  description,
  href,
  linkText,
  pending,
  empty,
  emptyIcon,
  emptyText,
  children,
}: {
  title: string;
  description: string;
  href?: string;
  linkText?: string;
  pending: boolean;
  empty: boolean;
  emptyIcon: React.ComponentType<{ className?: string }>;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        {href && (
          <CardAction>
            <Button variant="link" size="sm" className="h-auto p-0" asChild>
              <Link href={href}>{linkText}</Link>
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {pending ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((k) => (
              <Skeleton key={k} className="h-9" />
            ))}
          </div>
        ) : empty ? (
          <EmptyState icon={emptyIcon} title={emptyText} className="py-8" />
        ) : (
          <ul className="flex flex-col divide-y">{children}</ul>
        )}
      </CardContent>
    </Card>
  );
}

function LowStockCard({ d, pending }: { d?: Dashboard; pending: boolean }) {
  return (
    <ListCard
      title="Low stock"
      description="Runs out first, from the last 30 days of sales"
      href="/alerts"
      linkText={d && d.reorder > d.low_stock.length ? `All ${d.reorder}` : "Reorder list"}
      pending={pending}
      empty={!!d && d.low_stock.length === 0}
      emptyIcon={PackageCheck}
      emptyText="Stock is fine for now"
    >
      {d?.low_stock.map((r) => (
        <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.name}</p>
            <p className="text-muted-foreground text-xs">
              {qtyText(r.stock)} {r.unit} left
              {r.order > 0 && ` · order ${qtyText(r.order)} ${r.unit}`}
            </p>
          </div>
          {r.stock <= 0 ? (
            <Badge variant="destructive">Out of stock</Badge>
          ) : r.days_left !== null ? (
            <Badge variant={r.days_left < 3 ? "destructive" : "secondary"}>{daysText(r.days_left)}</Badge>
          ) : (
            <Badge variant="secondary">Below minimum</Badge>
          )}
        </li>
      ))}
    </ListCard>
  );
}

function ExpiryCard({ d, pending }: { d?: Dashboard; pending: boolean }) {
  return (
    <ListCard
      title="Expiring soon"
      description="Lots received with an expiry date in the next 30 days"
      href="/alerts"
      linkText={d && d.expiring > d.expiring_list.length ? `All ${d.expiring}` : "Expiry list"}
      pending={pending}
      empty={!!d && d.expiring_list.length === 0}
      emptyIcon={CalendarClock}
      emptyText="Nothing close to expiry"
    >
      {d?.expiring_list.map((e) => {
        const left = daysUntil(e.expiry);
        return (
          <li key={e.id} className="flex items-center gap-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{e.name}</p>
              <p className="text-muted-foreground text-xs">
                {dateText(e.expiry)} · {e.supplier}
              </p>
            </div>
            <Badge variant={left < 0 ? "destructive" : "secondary"}>{left < 0 ? "Expired" : daysText(left)}</Badge>
          </li>
        );
      })}
    </ListCard>
  );
}

function RegistersCard({ d, pending }: { d?: Dashboard; pending: boolean }) {
  return (
    <ListCard
      title="Open cash registers"
      description="Registers opened and not yet closed"
      href="/register"
      linkText="Cash register"
      pending={pending}
      empty={!!d && d.open_shifts.length === 0}
      emptyIcon={Wallet}
      emptyText="No register is open"
    >
      {d?.open_shifts.map((s) => (
        <li key={s.name + s.opened} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span className="font-medium">{s.name}</span>
          <span className="text-muted-foreground">Opened {when(s.opened)}</span>
        </li>
      ))}
    </ListCard>
  );
}
