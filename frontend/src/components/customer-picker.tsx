"use client";

import { Check, ChevronsUpDown, UserRound, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { money } from "@/lib/money";
import type { Customer } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Searchable customer chooser (name or mobile). */
export function CustomerPicker({
  customers,
  value,
  onChange,
  placeholder = "Walk-in customer",
}: {
  customers: Customer[];
  value: number | null;
  onChange: (id: number | null) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = customers.find((c) => c.id === value);
  return (
    <div className="flex gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={open} className="h-10 flex-1 justify-between px-3 font-normal">
            <span className="flex min-w-0 items-center gap-2">
              <UserRound className="text-muted-foreground size-4" />
              <span className={cn("truncate", !current && "text-muted-foreground")}>
                {current ? current.name : placeholder}
              </span>
            </span>
            <ChevronsUpDown className="text-muted-foreground size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-72 p-0" align="start">
          <Command
            filter={(v, search) => {
              const c = customers.find((x) => String(x.id) === v);
              return c && `${c.name} ${c.phone}`.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
            }}
          >
            <CommandInput placeholder="Name or mobile" />
            <CommandList>
              <CommandEmpty>No customer found.</CommandEmpty>
              <CommandGroup>
                {customers.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={String(c.id)}
                    onSelect={() => {
                      onChange(c.id);
                      setOpen(false);
                    }}
                  >
                    <Check className={cn("size-4", c.id === value ? "opacity-100" : "opacity-0")} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{c.name}</p>
                      {c.phone && <p className="text-muted-foreground text-xs">{c.phone}</p>}
                    </div>
                    {c.balance > 0 && <span className="text-destructive tabular text-xs">{money(c.balance)}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {current && (
        <Button variant="ghost" size="icon" className="size-10" onClick={() => onChange(null)} aria-label="Remove customer">
          <X />
        </Button>
      )}
    </div>
  );
}
