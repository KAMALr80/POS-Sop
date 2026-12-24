"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MoneyField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorText, post, put } from "@/lib/api";
import { toPaise } from "@/lib/money";
import type { Supplier } from "@/lib/types";

/** New or edit supplier (owner). Opening balance = what the shop already owes them. */
export function SupplierForm({
  open,
  supplier,
  onClose,
  onSaved,
}: {
  open: boolean;
  supplier: Supplier | null;
  onClose: () => void;
  onSaved?: (id: number) => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", phone: "", gstin: "", address: "", opening: "" });
  const [filledFor, setFilledFor] = useState(-1);
  const now = open ? (supplier?.id ?? 0) : -1;
  if (filledFor !== now) {
    setFilledFor(now);
    if (open) setF({ name: supplier?.name ?? "", phone: supplier?.phone ?? "", gstin: supplier?.gstin ?? "", address: supplier?.address ?? "", opening: "" });
  }
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      const opening = toPaise(f.opening);
      if (opening === null || opening < 0) throw new Error("Opening balance: enter an amount in rupees");
      const body = { name: f.name, phone: f.phone, gstin: f.gstin, address: f.address, ...(supplier ? {} : { opening }) };
      return supplier ? put<{ id: number }>(`suppliers/${supplier.id}`, body) : post<{ id: number }>("suppliers", body);
    },
    onSuccess: (r) => {
      toast.success(supplier ? "Supplier updated" : "Supplier added");
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onClose();
      onSaved?.(r.id);
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{supplier ? "Edit supplier" : "New supplier"}</DialogTitle>
          <DialogDescription>Distributors and wholesalers you buy from.</DialogDescription>
        </DialogHeader>
        <form
          id="supplier-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <TextField label="Name" value={f.name} onChange={set("name")} required autoFocus className="sm:col-span-2" />
          <TextField label="Mobile" value={f.phone} onChange={set("phone")} inputMode="tel" maxLength={15} />
          <TextField label="GSTIN" value={f.gstin} onChange={(v) => set("gstin")(v.toUpperCase())} maxLength={15} />
          <TextField label="Address" value={f.address} onChange={set("address")} className="sm:col-span-2" />
          {!supplier && <MoneyField label="Opening balance payable ₹" value={f.opening} onChange={set("opening")} hint="What you already owe them" />}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="supplier-form" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
