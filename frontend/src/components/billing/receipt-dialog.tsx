"use client";

import { CircleCheck, Printer, Undo2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Receipt } from "@/components/receipt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { money } from "@/lib/money";
import { printNode, receiptPage } from "@/lib/print";
import type { Sale } from "@/lib/types";

export function printReceipt(s: Sale) {
  printNode(<Receipt s={s} />, receiptPage(s.shop.paper));
}

export function ReceiptDialog({
  sale,
  fresh,
  onClose,
  onReturn,
}: {
  sale: Sale | null;
  fresh?: boolean;
  onClose: () => void;
  onReturn?: (s: Sale) => void;
}) {
  const printBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (sale) setTimeout(() => printBtn.current?.focus(), 50);
  }, [sale]);
  const returned = sale ? sale.lines.every((l) => l.returned >= l.qty) : false;
  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-md">
        {sale && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {fresh && <CircleCheck className="text-success size-5" />}
                {fresh ? "Bill created" : "Bill"} {sale.invoice_no}
              </DialogTitle>
              <DialogDescription>
                {money(sale.total)} · {sale.cust_name || "Walk-in"} · by {sale.cashier}
              </DialogDescription>
            </DialogHeader>
            {sale.returns.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {sale.returns.map((r) => (
                  <Badge key={r.note_no} variant="destructive">
                    {r.note_no} · {money(r.total)}
                  </Badge>
                ))}
              </div>
            )}
            <div className="max-h-[55vh] overflow-y-auto rounded-lg border bg-white p-3 shadow-inner">
              <Receipt s={sale} />
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              {onReturn && !fresh && !returned ? (
                <Button variant="destructive" onClick={() => onReturn(sale)}>
                  <Undo2 /> Return / cancel
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2 max-sm:grid max-sm:grid-cols-2 max-sm:[&>button]:h-12 max-sm:[&>button]:text-base">
                <Button variant="outline" onClick={onClose}>
                  {fresh ? "Next bill" : "Close"} <Kbd>Esc</Kbd>
                </Button>
                <Button ref={printBtn} onClick={() => printReceipt(sale)}>
                  <Printer /> Print
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
