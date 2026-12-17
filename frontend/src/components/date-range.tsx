"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { daysAgo, monthStart, today } from "@/lib/money";

export interface Range {
  from: string;
  to: string;
}

const PRESETS: [string, () => Range][] = [
  ["Today", () => ({ from: today(), to: today() })],
  ["Yesterday", () => ({ from: daysAgo(1), to: daysAgo(1) })],
  ["7 days", () => ({ from: daysAgo(6), to: today() })],
  ["This month", () => ({ from: monthStart(), to: today() })],
  ["30 days", () => ({ from: daysAgo(29), to: today() })],
];

export function DateRange({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 max-md:w-full">
      <div className="flex items-center gap-1.5 max-md:w-full">
        <Input
          type="date"
          aria-label="From"
          className="h-9 w-[150px] max-md:w-auto max-md:min-w-0 max-md:flex-1"
          value={value.from}
          max={value.to}
          onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
        />
        <span className="text-muted-foreground text-sm">to</span>
        <Input
          type="date"
          aria-label="To"
          className="h-9 w-[150px] max-md:w-auto max-md:min-w-0 max-md:flex-1"
          value={value.to}
          min={value.from}
          onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
        />
      </div>
      <div className="bg-muted flex flex-wrap rounded-lg p-0.5 max-md:order-first max-md:w-full max-md:flex-nowrap max-md:overflow-x-auto max-md:[scrollbar-width:none]">
        {PRESETS.map(([label, f]) => {
          const r = f();
          const on = r.from === value.from && r.to === value.to;
          return (
            <Button
              key={label}
              size="sm"
              variant="ghost"
              className={cn("shrink-0 max-md:flex-1", on ? "bg-background hover:bg-background shadow-xs" : "text-muted-foreground")}
              onClick={() => onChange(r)}
            >
              {label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
