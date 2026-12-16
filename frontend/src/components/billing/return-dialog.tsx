"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorText, post } from "@/lib/api";
import { money, qtyText, toMilli } from "@/lib/money";
import type { ReturnResult, Sale } from "@/lib/types";

/** Owner only: return part or all of a bill. Credit is reduced first, the rest refunded. */
export function ReturnDialog({ sale, onClose, onDone }: { sale: Sale | null; onClose: () => void; onDone: (r: ReturnResult) => void }) {
  const qc = useQueryClient();
  const [qty, setQty] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState("cash");
  const [error, setError] = useState("");
  const [shownFor, setShownFor] = useState(sale);
  if (shownFor !== sale) {
    setShownFor(sale);
    setQty({});
    setReason("");
    setMode("cash");
    setError("");
  }
  const lines = sale?.lines.filter((l) => l.qty > l.returned) ?? [];

  const save = useMutation({
    mutationFn: () => {
      const out: Record<number, number> = {};
      for (const l of lines) {
        const m = toMilli(qty[l.id] ?? "");
        if (m === null || m < 0) throw new Error(`${l.name}: enter a number`);
        if (m > 0) out[l.id] = m;
      }
      return post<ReturnResult>(`sales/${sale?.id}/returns`, { qty: out, reason, refund_mode: mode });
    },
    onSuccess: (r) => {
      toast.success(`Credit note ${r.note_no} · ${money(r.total)}`);
      void qc.invalidateQueries({ queryKey: ["items"] });
      void qc.invalidateQueries({ queryKey: ["sales"] });
      void qc.invalidateQueries({ queryKey: ["customers"] });
      onDone(r);
    },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Return from {sale?.invoice_no}</DialogTitle>
          <DialogDescription>Stock goes back on the shelf. If the customer owes money, it is reduced first.</DialogDescription>
        </DialogHeader>
        {lines.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">This bill has already been fully returned.</p>
        ) : (
          <form
            id="return-form"
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              save.mutate();
            }}
          >
            <div className="max-h-72 overflow-y-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Can return</TableHead>
                    <TableHead className="w-28 text-right">Return qty</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="font-medium">{l.name}</TableCell>
                      <TableCell className="tabular text-right">
                        {qtyText(l.qty - l.returned)} {l.unit}
                      </TableCell>
                      <TableCell>
                        <Input
                          aria-label={`Return quantity of ${l.name}`}
                          inputMode="decimal"
                          className="tabular h-8 text-right"
                          placeholder="0"
                          value={qty[l.id] ?? ""}
                          onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setQty(Object.fromEntries(lines.map((l) => [l.id, qtyText(l.qty - l.returned)])))}
            >
              Whole bill (cancel)
            </Button>
            <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reason">Reason</Label>
                <Input id="reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged, wrong item, …" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Refund by</Label>
                <Select value={mode} onValueChange={setMode}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="upi">UPI</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {lines.length > 0 && (
            <Button type="submit" form="return-form" variant="destructive" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />} Confirm return
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
