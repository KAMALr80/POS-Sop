"use client";

import { ScanBarcode, Search } from "lucide-react";
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Kbd } from "@/components/ui/kbd";
import { money, qtyText } from "@/lib/money";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface ItemSearchHandle {
  focus: () => void;
}

/**
 * Scan box with suggestions. A barcode scanner types the code and presses Enter: an exact barcode
 * adds the item at once. Typed words match name and barcode; ↑ ↓ choose, Enter adds.
 */
export const ItemSearch = forwardRef<
  ItemSearchHandle,
  { items: Item[]; onPick: (it: Item) => void; placeholder?: string; autoFocus?: boolean; showStock?: boolean; className?: string }
>(function ItemSearch({ items, onPick, placeholder, autoFocus, showStock = true, className }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }));

  const byBarcode = useMemo(() => new Map(items.filter((i) => i.barcode).map((i) => [i.barcode as string, i])), [items]);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return items.filter((i) => words.every((w) => `${i.name} ${i.barcode ?? ""} ${i.brand}`.toLowerCase().includes(w))).slice(0, 40);
  }, [q, items]);

  const pick = (it: Item) => {
    setQ("");
    setOpen(false);
    onPick(it);
  };

  return (
    <div className={cn("relative", className)}>
      <div className="relative">
        <ScanBarcode className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2" />
        <input
          ref={input}
          value={q}
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={open && list.length > 0}
          aria-controls="item-search-list"
          aria-label="Scan a barcode or search items"
          placeholder={placeholder ?? "Scan a barcode or type an item name"}
          autoComplete="off"
          spellCheck={false}
          className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/40 h-12 w-full rounded-xl border pr-16 pl-11 text-base shadow-xs outline-none focus-visible:ring-3"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSel((s) => Math.min(s + 1, list.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const v = q.trim();
              if (!v) return;
              const exact = byBarcode.get(v);
              if (exact) pick(exact);
              else if (/^\d{6,}$/.test(v)) {
                toast.error(`No item has barcode ${v}`);
                input.current?.select();
              } else if (list[sel]) pick(list[sel]);
            } else if (e.key === "Escape") {
              if (q) setQ("");
              else setOpen(false);
            }
          }}
        />
        <Kbd className="absolute top-1/2 right-3 -translate-y-1/2">F2</Kbd>
      </div>
      {open && list.length > 0 && (
        <ul
          id="item-search-list"
          role="listbox"
          className="bg-popover text-popover-foreground absolute z-40 mt-1.5 max-h-[min(420px,60vh)] w-full overflow-y-auto rounded-xl border p-1 shadow-lg"
        >
          {list.map((it, i) => (
            <li
              key={it.id}
              role="option"
              aria-selected={i === sel}
              ref={(el) => {
                if (i === sel) el?.scrollIntoView({ block: "nearest" });
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(it);
              }}
              onMouseEnter={() => setSel(i)}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2",
                i === sel && "bg-accent text-accent-foreground",
              )}
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{it.name}</p>
                <p className="text-muted-foreground truncate font-mono text-xs">{it.barcode}</p>
              </div>
              <div className="tabular shrink-0 text-right text-sm">
                <p className="font-medium">
                  {money(it.price)}
                  <span className="text-muted-foreground font-normal">/{it.unit}</span>
                </p>
                {showStock && (
                  <p className={cn("text-xs", it.stock <= 0 ? "text-destructive" : "text-muted-foreground")}>
                    Stock {qtyText(it.stock)}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {open && q.trim() && list.length === 0 && !/^\d{6,}$/.test(q.trim()) && (
        <div className="bg-popover text-muted-foreground absolute z-40 mt-1.5 flex w-full items-center gap-2 rounded-xl border px-4 py-3 text-sm shadow-lg">
          <Search className="size-4" /> No item matches “{q.trim()}”
        </div>
      )}
    </div>
  );
});
