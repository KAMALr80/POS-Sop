"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MoneyField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorText, post, put } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { rupeesText, toPaise } from "@/lib/money";
import type { Customer } from "@/lib/types";

/** New or edit customer. Opening credit and credit limit are owner-only (the server checks too). */
export function CustomerForm({
  open,
  onOpenChange,
  customer,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customer?: Customer | null;
  onSaved?: (id: number) => void;
}) {
  const { isOwner } = useAuth();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", phone: "", gstin: "", address: "", opening: "", credit_limit: "" });
  // fill the form each time it opens (empty for a new customer)
  const [filledFor, setFilledFor] = useState(-1);
  const now = open ? (customer?.id ?? 0) : -1;
  if (filledFor !== now) {
    setFilledFor(now);
    if (open)
      setF({
        name: customer?.name ?? "",
        phone: customer?.phone ?? "",
        gstin: customer?.gstin ?? "",
        address: customer?.address ?? "",
        opening: "",
        credit_limit: customer ? rupeesText(customer.credit_limit) : "",
      });
  }
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const save = useMutation({
    mutationFn: async () => {
      const opening = toPaise(f.opening);
      const limit = toPaise(f.credit_limit);
      if (opening === null || limit === null) throw new Error("Enter amounts as numbers, e.g. 250 or 99.50");
      const body = {
        name: f.name,
        phone: f.phone,
        gstin: f.gstin,
        address: f.address,
        ...(!customer && isOwner ? { opening } : {}),
        ...(isOwner ? { credit_limit: limit } : {}),
      };
      return customer ? put<{ id: number }>(`customers/${customer.id}`, body) : post<{ id: number }>("customers", body);
    },
    onSuccess: (r) => {
      toast.success(customer ? "Customer updated" : "Customer added");
      void qc.invalidateQueries({ queryKey: ["customers"] });
      onOpenChange(false);
      onSaved?.(r.id);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{customer ? "Edit customer" : "New customer"}</DialogTitle>
          <DialogDescription>Mobile number lets you send payment reminders on WhatsApp.</DialogDescription>
        </DialogHeader>
        <form
          id="customer-form"
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <TextField label="Name" value={f.name} onChange={set("name")} required autoFocus className="sm:col-span-2" />
          <TextField label="Mobile" value={f.phone} onChange={set("phone")} inputMode="tel" maxLength={15} />
          <TextField label="GSTIN (if any)" value={f.gstin} onChange={(v) => set("gstin")(v.toUpperCase())} maxLength={15} />
          <TextField label="Address" value={f.address} onChange={set("address")} className="sm:col-span-2" />
          {!customer && isOwner && <MoneyField label="Opening credit ₹" value={f.opening} onChange={set("opening")} hint="Money they already owe" />}
          {isOwner && <MoneyField label="Credit limit ₹" value={f.credit_limit} onChange={set("credit_limit")} hint="Blank or 0 = no limit" />}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
