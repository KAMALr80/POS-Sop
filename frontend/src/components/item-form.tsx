"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormField, MoneyField, TextField } from "@/components/form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { errorText, post, put } from "@/lib/api";
import { useFeature } from "@/lib/subscription";
import { LOOSE_UNITS, UNITS, qtyText, rupeesText, toMilli, toPaise } from "@/lib/money";
import type { Item } from "@/lib/types";

const GST_RATES = ["0", "0.25", "3", "5", "12", "18", "28", "40"];

type Form = Record<
  | "name" | "category" | "brand" | "barcode" | "unit" | "hsn" | "gst_rate" | "mrp" | "price" | "cost"
  | "opening_stock" | "min_stock" | "offer_price" | "offer_from" | "offer_to" | "bulk_qty" | "bulk_price",
  string
>;

function fill(it: Item | null): Form {
  const m = (p: number | undefined) => (p ? rupeesText(p) : "");
  const q = (x: number) => (x ? qtyText(x) : "");
  return {
    name: it?.name ?? "",
    category: it?.category ?? "",
    brand: it?.brand ?? "",
    barcode: it?.barcode ?? "",
    unit: it?.unit ?? "pcs",
    hsn: it?.hsn ?? "",
    gst_rate: it ? String(it.gst_rate) : "0",
    mrp: m(it?.mrp),
    price: m(it?.price),
    cost: m(it?.cost),
    opening_stock: "",
    min_stock: q(it?.min_stock ?? 0),
    offer_price: m(it?.offer_price),
    offer_from: it?.offer_from ?? "",
    offer_to: it?.offer_to ?? "",
    bulk_qty: q(it?.bulk_qty ?? 0),
    bulk_price: m(it?.bulk_price),
  };
}

export interface SavedItem {
  id: number;
  barcode: string;
  name: string;
  price: number;
  mrp: number;
  unit: string;
  opening: number;
}

/**
 * New or edit item (owner). Prices include GST. A blank barcode gets a generated EAN-13 that the label
 * printer can print. The server checks every rule again.
 */
export function ItemForm({
  open,
  item,
  categories = [],
  onClose,
  onSaved,
}: {
  open: boolean;
  item: Item | null;
  categories?: string[];
  onClose: () => void;
  onSaved?: (s: SavedItem) => void;
}) {
  const qc = useQueryClient();
  const offers = useFeature("loyalty");
  const [f, setF] = useState<Form>(fill(null));
  const [error, setError] = useState("");
  const [filledFor, setFilledFor] = useState<number>(-1);
  const now = open ? (item?.id ?? 0) : -1;
  if (filledFor !== now) {
    setFilledFor(now);
    if (open) {
      setF(fill(item));
      setError("");
    }
  }
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const loose = LOOSE_UNITS.includes(f.unit);

  const save = useMutation({
    mutationFn: async () => {
      const paise = (k: keyof Form, name: string) => {
        const v = toPaise(f[k]);
        if (v === null || v < 0) throw new Error(`${name}: enter an amount in rupees, e.g. 45 or 12.50`);
        return v;
      };
      const milli = (k: keyof Form, name: string) => {
        const v = toMilli(f[k]);
        if (v === null || v < 0) throw new Error(`${name}: enter a number`);
        return v;
      };
      const body = {
        name: f.name,
        category: f.category,
        brand: f.brand,
        barcode: f.barcode.trim(),
        unit: f.unit,
        hsn: f.hsn.trim(),
        gst_rate: f.gst_rate.trim() || "0",
        mrp: paise("mrp", "MRP"),
        price: paise("price", "Selling price"),
        cost: paise("cost", "Purchase rate"),
        min_stock: milli("min_stock", "Low-stock alert"),
        offer_price: paise("offer_price", "Offer price"),
        offer_from: f.offer_from,
        offer_to: f.offer_to,
        bulk_qty: milli("bulk_qty", "Bulk quantity"),
        bulk_price: paise("bulk_price", "Bulk price"),
        ...(item ? {} : { opening_stock: milli("opening_stock", "Current stock") }),
      };
      const r = item ? await put<{ id: number; barcode: string }>(`items/${item.id}`, body) : await post<{ id: number; barcode: string }>("items", body);
      return { ...r, name: body.name, price: body.price, mrp: body.mrp, unit: body.unit, opening: item ? 0 : body.opening_stock ?? 0 };
    },
    onSuccess: (r) => {
      toast.success(item ? "Item updated" : `Item added · barcode ${r.barcode}`);
      void qc.invalidateQueries({ queryKey: ["items"] });
      onClose();
      onSaved?.(r);
    },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.name}` : "New item"}</DialogTitle>
          <DialogDescription>Prices include GST. Leave the barcode blank and one is made for the label printer.</DialogDescription>
        </DialogHeader>
        <form
          id="item-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <TextField label="Name" value={f.name} onChange={set("name")} required autoFocus maxLength={120} className="col-span-2 sm:col-span-6" />
            <TextField label="Category" value={f.category} onChange={set("category")} list="item-categories" maxLength={40} className="sm:col-span-2" />
            <datalist id="item-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <TextField label="Brand" value={f.brand} onChange={set("brand")} maxLength={40} className="sm:col-span-2" />
            <FormField label="Unit" className="sm:col-span-2">
              {(id) => (
                <Select value={f.unit} onValueChange={set("unit")}>
                  <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {UNITS.map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
            <TextField
              label="Barcode"
              value={f.barcode}
              onChange={set("barcode")}
              maxLength={60}
              placeholder="Scan, or leave blank"
              className="font-mono sm:col-span-3"
            />
            <TextField label="HSN code" value={f.hsn} onChange={(v) => set("hsn")(v.replace(/\D/g, ""))} inputMode="numeric" maxLength={8} className="sm:col-span-1" />
            <FormField label="GST %" className="sm:col-span-2" hint="Included in the price">
              {(id) => (
                <>
                  <Input id={id} list="gst-rates" inputMode="decimal" value={f.gst_rate} onChange={(e) => set("gst_rate")(e.target.value)} />
                  <datalist id="gst-rates">
                    {GST_RATES.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </>
              )}
            </FormField>
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-3">
            <legend className="text-muted-foreground mb-1 text-xs font-medium tracking-wide uppercase">Price</legend>
            <MoneyField label="MRP ₹" value={f.mrp} onChange={set("mrp")} hint={loose ? "Blank for loose goods" : undefined} />
            <MoneyField label={`Selling price ₹${loose ? ` per ${f.unit}` : ""}`} value={f.price} onChange={set("price")} required />
            <MoneyField label="Purchase rate ₹" value={f.cost} onChange={set("cost")} hint="Incl. GST; purchases update it" />
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-3">
            <legend className="text-muted-foreground mb-1 text-xs font-medium tracking-wide uppercase">Stock</legend>
            {!item && <TextField label={`Current stock (${f.unit})`} value={f.opening_stock} onChange={set("opening_stock")} inputMode="decimal" placeholder="0" />}
            <TextField label="Low-stock alert below" value={f.min_stock} onChange={set("min_stock")} inputMode="decimal" placeholder="0 = no alert" />
          </fieldset>

          {offers && (
            <fieldset className="grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-3">
              <legend className="text-muted-foreground mb-1 text-xs font-medium tracking-wide uppercase">Offers (optional)</legend>
              <MoneyField label="Offer price ₹" value={f.offer_price} onChange={set("offer_price")} className="col-span-2 sm:col-span-1" />
              <TextField label="Offer from" type="date" value={f.offer_from} onChange={set("offer_from")} />
              <TextField label="Offer until" type="date" value={f.offer_to} onChange={set("offer_to")} />
              <TextField label="Bulk quantity" value={f.bulk_qty} onChange={set("bulk_qty")} inputMode="decimal" placeholder="e.g. 6" />
              <MoneyField label="Price each at bulk quantity ₹" value={f.bulk_price} onChange={set("bulk_price")} className="col-span-2" />
            </fieldset>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="item-form" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save item
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
