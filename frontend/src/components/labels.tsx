"use client";

import JsBarcode from "jsbarcode";
import { Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label as FieldLabel } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LOOSE_UNITS, money } from "@/lib/money";
import { printNode } from "@/lib/print";
import type { Item } from "@/lib/types";

export type LabelSize = "50x25" | "38x25" | "a4";
export const LABEL_SIZES: [LabelSize, string][] = [
  ["50x25", "Label roll 50 × 25 mm"],
  ["38x25", "Label roll 38 × 25 mm"],
  ["a4", "A4 sheet, 3 columns"],
];
export type LabelItem = Pick<Item, "name" | "barcode" | "price" | "mrp" | "unit">;
export interface LabelEntry {
  item: LabelItem;
  copies: number;
}

const MAX_COPIES = 500;

/** A valid EAN-13 prints as EAN-13 (what scanners expect on retail packs); anything else as CODE128. */
export function isEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const sum = [...code.slice(0, 12)].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return Number(code[12]) === (10 - (sum % 10)) % 10;
}

/** SVG markup for a barcode, scaled by CSS to the label. Empty when the code cannot be encoded. */
function barcodeMarkup(code: string): string {
  if (typeof document === "undefined") return "";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  try {
    JsBarcode(svg, code, { format: isEan13(code) ? "EAN13" : "CODE128", height: 45, width: 2, fontSize: 16, margin: 8 });
  } catch {
    return "";
  }
  svg.setAttribute("viewBox", `0 0 ${parseFloat(svg.getAttribute("width") ?? "0")} ${parseFloat(svg.getAttribute("height") ?? "0")}`);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.removeAttribute("style");
  return svg.outerHTML; // JsBarcode writes the text with textContent, so the markup is escaped
}

export function Barcode({ code, className }: { code: string; className?: string }) {
  const markup = useMemo(() => barcodeMarkup(code), [code]);
  if (!markup) return <div className={className}>{code}</div>;
  return <div className={className} dangerouslySetInnerHTML={{ __html: markup }} />;
}

/** One sticker: name, barcode, prices. Sizes are in mm (globals.css). */
export function PosLabel({ item, size }: { item: LabelItem; size: LabelSize }) {
  return (
    <div className={`pos-label l${size}`}>
      <div className="lname">{item.name}</div>
      <Barcode code={item.barcode ?? ""} className="lcode" />
      <div className="lprice">
        {item.mrp ? `MRP ${money(item.mrp)}  ` : ""}Our price {money(item.price)}
        {LOOSE_UNITS.includes(item.unit) && `/${item.unit}`}
      </div>
    </div>
  );
}

export function printLabels(entries: LabelEntry[], size: LabelSize) {
  const out = entries.flatMap((e, i) =>
    Array.from({ length: Math.min(MAX_COPIES, Math.max(0, e.copies)) }, (_, k) => <PosLabel key={`${i}-${k}`} item={e.item} size={size} />),
  );
  if (!out.length) return toast.error("Nothing to print");
  const [w, h] = size.split("x");
  printNode(
    <div className={size === "a4" ? "label-sheet" : "label-roll"}>{out}</div>,
    size === "a4" ? "@page { size: A4; margin: 8mm; }" : `@page { size: ${w}mm ${h}mm; margin: 0; }`,
  );
}

function savedSize(): LabelSize {
  const v = typeof window === "undefined" ? null : localStorage.getItem("pos_label");
  return v === "38x25" || v === "a4" ? v : "50x25";
}

/** Choose copies and size, see a preview, print. Used after adding an item or a purchase, and on the labels page. */
export function LabelDialog({
  entries,
  onClose,
  title = "Print barcode labels",
  description = "Stick these on the packs so they scan at the counter.",
}: {
  entries: LabelEntry[] | null;
  onClose: () => void;
  title?: string;
  description?: string;
}) {
  const [size, setSize] = useState<LabelSize>("50x25");
  const [copies, setCopies] = useState<string[]>([]);
  const [shownFor, setShownFor] = useState<LabelEntry[] | null>(null);
  if (shownFor !== entries) {
    setShownFor(entries);
    if (entries) {
      setCopies(entries.map((e) => String(e.copies)));
      setSize(savedSize());
    }
  }
  const usable = (entries ?? []).filter((e) => e.item.barcode);
  const missing = (entries?.length ?? 0) - usable.length;
  const total = (entries ?? []).reduce((a, e, i) => a + (e.item.barcode ? Math.min(MAX_COPIES, Math.max(0, Math.floor(Number(copies[i]) || 0))) : 0), 0);

  return (
    <Dialog open={!!entries} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {usable[0] && (
          <div className="bg-muted/60 flex justify-center overflow-hidden rounded-xl border p-5">
            <div className="origin-center scale-[1.6] py-6 shadow-sm">
              <PosLabel item={usable[0].item} size={size === "a4" ? "a4" : size} />
            </div>
          </div>
        )}
        <div className="max-h-64 overflow-y-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Barcode</TableHead>
                <TableHead className="w-24 text-right">Labels</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(entries ?? []).map((e, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{e.item.name}</TableCell>
                  <TableCell className="text-muted-foreground font-mono text-xs">{e.item.barcode || "no barcode"}</TableCell>
                  <TableCell>
                    <Input
                      aria-label={`Labels for ${e.item.name}`}
                      inputMode="numeric"
                      className="tabular h-8 text-right"
                      disabled={!e.item.barcode}
                      value={copies[i] ?? ""}
                      onChange={(ev) => setCopies((c) => c.map((x, j) => (j === i ? ev.target.value.replace(/\D/g, "") : x)))}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {missing > 0 && <p className="text-muted-foreground text-xs">{missing} item(s) have no barcode; edit them in Inventory to get one.</p>}
        <div className="flex flex-col gap-1.5">
          <FieldLabel>Label size</FieldLabel>
          <Select
            value={size}
            onValueChange={(v) => {
              setSize(v as LabelSize);
              localStorage.setItem("pos_label", v);
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LABEL_SIZES.map(([v, l]) => (
                <SelectItem key={v} value={v}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Not now
          </Button>
          <Button
            disabled={!total}
            onClick={() =>
              printLabels(
                (entries ?? []).map((e, i) => ({ item: e.item, copies: e.item.barcode ? Math.floor(Number(copies[i]) || 0) : 0 })),
                size,
              )
            }
          >
            <Printer /> Print {total || ""} label{total === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Labels to suggest for stock received: one per pack for counted goods, one for loose goods. */
export function suggestedCopies(unit: string, qtyMilli: number): number {
  return unit === "pcs" || unit === "pkt" ? Math.max(1, Math.round(qtyMilli / 1000)) : 1;
}
