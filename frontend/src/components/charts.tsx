"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, XAxis, YAxis } from "recharts";
import { EmptyState, ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { moneyCompact } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Chart colours, in this fixed order (validated for colour-blind separation in light and dark;
 * defined in globals.css). A colour follows the thing it stands for: cash is always series 1.
 */
export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"] as const;

export interface TipRow {
  label: string;
  value: string;
  color?: string;
}

/** Tooltip body: the value leads, the name follows; a short line keys the series. */
export function TipBox({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="bg-popover text-popover-foreground min-w-36 rounded-lg border px-3 py-2 text-xs shadow-md">
      <p className="text-muted-foreground mb-1">{title}</p>
      <div className="flex flex-col gap-0.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center gap-2">
            {r.color && <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: r.color }} />}
            <span className="tabular text-sm font-semibold">{r.value}</span>
            <span className="text-muted-foreground">{r.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A card that holds one chart, with loading, error and empty states and a switch to a table
 * (the same numbers without hovering). While new data loads the old chart stays, dimmed.
 */
export function ChartCard({
  title,
  description,
  query,
  empty,
  emptyText = "Nothing to show for these dates.",
  table,
  children,
  className,
  height = 240,
}: {
  title: string;
  description?: React.ReactNode;
  query: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    isFetching?: boolean;
    isPlaceholderData?: boolean;
    refetch: () => unknown;
  };
  empty?: boolean;
  emptyText?: string;
  table?: () => React.ReactNode;
  children: () => React.ReactNode;
  className?: string;
  height?: number;
}) {
  const [asTable, setAsTable] = useState(false);
  const ready = !query.isPending && !query.isError;
  return (
    <Card className={cn("gap-3", className)}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {table && ready && !empty && (
          <CardAction>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={asTable ? `Show ${title} as a chart` : `Show ${title} as a table`}
              title={asTable ? "Show as chart" : "Show as table"}
              onClick={() => setAsTable((v) => !v)}
            >
              {asTable ? <BarChart3 /> : <Table2 />}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className={cn("transition-opacity", query.isPlaceholderData && "opacity-60")}>
        {query.isPending ? (
          <Skeleton className="w-full rounded-lg" style={{ height }} />
        ) : query.isError ? (
          <ErrorState error={query.error} retry={() => query.refetch()} />
        ) : empty ? (
          <div className="grid place-items-center" style={{ minHeight: height }}>
            <EmptyState icon={BarChart3} title={emptyText} className="py-6" />
          </div>
        ) : asTable && table ? (
          <div className="max-h-[320px] overflow-y-auto">{table()}</div>
        ) : (
          children()
        )}
      </CardContent>
    </Card>
  );
}

const axisTick = { fontSize: 11 };

/**
 * Columns over time or hours, one hue, values in rupees (paise in the data).
 * `average` draws a dashed reference line with its name and number.
 */
export function Columns<T extends object>({
  data,
  x,
  y,
  xTick,
  tip,
  label,
  height = 240,
  average,
  color = SERIES[0],
}: {
  data: T[];
  x: keyof T & string;
  y: keyof T & string;
  xTick: (v: T[keyof T & string]) => string;
  tip: (d: T) => { title: string; rows: TipRow[] };
  label: string;
  height?: number;
  average?: { value: number; label: string };
  color?: string;
}) {
  const config = { [y]: { label, color } } satisfies ChartConfig;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }} aria-label={label}>
      <BarChart data={data} margin={{ top: 8, right: average ? 60 : 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey={x as string} tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={axisTick} tickFormatter={xTick} minTickGap={12} />
        <YAxis tickLine={false} axisLine={false} tick={axisTick} width={52} tickFormatter={(v: number) => moneyCompact(v)} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const d = payload?.[0]?.payload as T | undefined;
            if (!active || !d) return null;
            const t = tip(d);
            return <TipBox title={t.title} rows={t.rows} />;
          }}
        />
        {average && average.value > 0 && (
          <ReferenceLine
            y={average.value}
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            ifOverflow="extendDomain"
            label={{
              value: `${average.label} ${moneyCompact(average.value)}`,
              position: "right",
              fontSize: 11,
              fill: "var(--muted-foreground)",
            }}
          />
        )}
        <Bar dataKey={y as string} fill={color} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  );
}

/** Two measures in rupees side by side (for example sales and profit per month), with a legend. */
export function PairedColumns<T extends object>({
  data,
  x,
  series,
  xTick,
  tip,
  height = 260,
}: {
  data: T[];
  x: keyof T & string;
  series: { key: keyof T & string; label: string }[];
  xTick: (v: T[keyof T & string]) => string;
  tip: (d: T) => { title: string; rows: TipRow[] };
  height?: number;
}) {
  const config: ChartConfig = Object.fromEntries(series.map((s, i) => [s.key, { label: s.label, color: SERIES[i] }]));
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey={x as string} tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={axisTick} tickFormatter={xTick} minTickGap={8} />
        <YAxis tickLine={false} axisLine={false} tick={axisTick} width={52} tickFormatter={(v: number) => moneyCompact(v)} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const d = payload?.[0]?.payload as T | undefined;
            if (!active || !d) return null;
            const t = tip(d);
            return <TipBox title={t.title} rows={t.rows} />;
          }}
        />
        <Legend
          verticalAlign="top"
          align="left"
          height={28}
          content={() => (
            <div className="text-muted-foreground flex gap-4 text-xs">
              {series.map((s, i) => (
                <span key={s.key} className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px]" style={{ background: SERIES[i] }} />
                  {s.label}
                </span>
              ))}
            </div>
          )}
        />
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key as string} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

export interface RankedRow {
  key: string | number;
  name: string;
  value: number;
  valueText: string;
  /** extra lines for the hover card, e.g. profit and quantity */
  details?: TipRow[];
}

/**
 * Ranked horizontal bars on one baseline, largest first, one hue; the value sits at the bar's tip.
 * Each row is focusable and shows its details on hover or focus.
 */
export function RankedBars({ rows, label }: { rows: RankedRow[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-1.5" aria-label={label}>
      {rows.map((r) => {
        const pct = Math.max(0, (r.value / max) * 100);
        const row = (
          <li
            tabIndex={r.details ? 0 : undefined}
            className="hover:bg-muted/60 focus-visible:ring-ring/50 grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-1.5 py-1 outline-none focus-visible:ring-2"
          >
            <span className="truncate text-sm" title={r.name}>
              {r.name}
            </span>
            <span className="flex h-3.5 items-center">
              <span
                className="h-full rounded-r-[4px]"
                style={{
                  width: `${pct}%`,
                  minWidth: r.value > 0 ? 2 : 0,
                  background: SERIES[0],
                }}
              />
            </span>
            <span className="tabular min-w-16 text-right text-sm font-medium">{r.valueText}</span>
          </li>
        );
        if (!r.details) return <div key={r.key}>{row}</div>;
        return (
          <Tooltip key={r.key}>
            <TooltipTrigger asChild>{row}</TooltipTrigger>
            <TooltipContent side="top" className="bg-transparent p-0 shadow-none [&>span:has(>svg)]:hidden">
              <TipBox title={r.name} rows={[{ label: "", value: r.valueText }, ...r.details].filter((x) => x.label || x.value)} />
            </TooltipContent>
          </Tooltip>
        );
      })}
    </ul>
  );
}

/**
 * One whole split into a few parts (how customers paid): a thin segmented bar with no text,
 * and the figures in the rows below it, each keyed with the part's colour.
 */
export function SplitBar({ parts, format }: { parts: { key: string; label: string; value: number; color: string }[]; format: (v: number) => string }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${format(p.value)} (${total ? Math.round((p.value / total) * 100) : 0}%)`).join(", ")}
      >
        {shown.map((p) => (
          <span
            key={p.key}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${(p.value / total) * 100}%`,
              background: p.color,
            }}
          />
        ))}
      </div>
      <ul className="flex flex-col divide-y">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2.5 py-2 text-sm">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
            <span className="flex-1">{p.label}</span>
            <span className="tabular text-muted-foreground w-12 text-right text-xs">{total ? `${Math.round((p.value / total) * 100)}%` : "–"}</span>
            <span className="tabular w-24 text-right font-medium">{format(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "14:00" style hour label: 9 -> "9 am", 13 -> "1 pm" */
export function hourText(h: number): string {
  const n = h % 12 === 0 ? 12 : h % 12;
  return `${n} ${h < 12 ? "am" : "pm"}`;
}

/** Fill the hours between the first and last busy hour so quiet hours show as gaps. */
export function hourSpan<T extends { hour: number; bills: number; amount: number }>(rows: T[]): { hour: number; bills: number; amount: number }[] {
  if (!rows.length) return [];
  const lo = Math.min(...rows.map((r) => r.hour));
  const hi = Math.max(...rows.map((r) => r.hour));
  const by = new Map(rows.map((r) => [r.hour, r]));
  return Array.from({ length: hi - lo + 1 }, (_, i) => {
    const h = lo + i;
    const r = by.get(h);
    return { hour: h, bills: r?.bills ?? 0, amount: r?.amount ?? 0 };
  });
}
