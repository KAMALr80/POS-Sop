"use client";

import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ReceiptDialog } from "@/components/billing/receipt-dialog";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorText, get } from "@/lib/api";
import { dateText, money, qtyText } from "@/lib/money";
import type { CustomerProfile, Sale } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useState } from "react";

/** What a customer buys and how often: totals, favourite items, recent bills. */
export function CustomerProfileDialog({ customerId, onClose }: { customerId: number | null; onClose: () => void }) {
  const p = useQuery({ queryKey: ["customer-profile", customerId], queryFn: () => get<CustomerProfile>(`customers/${customerId}/profile`), enabled: !!customerId });
  const [bill, setBill] = useState<Sale | null>(null);
  const open = async (id: number) => {
    try {
      setBill(await get<Sale>(`sales/${id}`));
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const d = p.data;
  return (
    <>
      <Dialog open={!!customerId} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{d?.customer.name ?? "Customer"}</DialogTitle>
            <DialogDescription>{d ? [d.customer.phone, d.customer.address].filter(Boolean).join(" · ") || "Purchase history" : " "}</DialogDescription>
          </DialogHeader>
          {p.isPending ? (
            <div className="grid gap-3 sm:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          ) : p.isError ? (
            <ErrorState error={p.error} retry={() => p.refetch()} />
          ) : (
            d && (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tile label="Total spent" value={money(d.stats.spent)} />
                  <Tile label="Visits" value={String(d.stats.visits)} sub={d.stats.last ? `Last ${dateText(d.stats.last)}` : undefined} />
                  <Tile label="Points" value={String(d.points)} />
                  <Tile label={d.balance < 0 ? "Advance" : "Owes"} value={money(Math.abs(d.balance))} tone={d.balance > 0 ? "bad" : undefined} />
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <section>
                    <h3 className="mb-2 text-sm font-medium">Buys most</h3>
                    <div className="rounded-lg border">
                      {d.top.length === 0 ? (
                        <p className="text-muted-foreground py-6 text-center text-sm">No purchases yet.</p>
                      ) : (
                        <Table>
                          <TableBody>
                            {d.top.map((t, i) => (
                              <TableRow key={i}>
                                <TableCell className="font-medium">{t.name}</TableCell>
                                <TableCell className="tabular text-muted-foreground text-right">
                                  {qtyText(t.qty)} {t.unit}
                                </TableCell>
                                <TableCell className="tabular text-right">{money(t.amount)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </div>
                  </section>
                  <section>
                    <h3 className="mb-2 text-sm font-medium">Recent bills</h3>
                    <div className="max-h-80 overflow-y-auto rounded-lg border">
                      {d.bills.length === 0 ? (
                        <p className="text-muted-foreground py-6 text-center text-sm">No bills yet.</p>
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Bill</TableHead>
                              <TableHead>Date</TableHead>
                              <TableHead className="text-right">Total</TableHead>
                              <TableHead />
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {d.bills.map((b) => (
                              <TableRow key={b.id}>
                                <TableCell className="font-mono text-xs">{b.invoice_no}</TableCell>
                                <TableCell className="text-muted-foreground">{dateText(b.ts)}</TableCell>
                                <TableCell className="tabular text-right">
                                  {money(b.total)}
                                  {b.credit > 0 && <div className="text-destructive text-xs">{money(b.credit)} on credit</div>}
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button variant="ghost" size="sm" onClick={() => void open(b.id)}>
                                    Open
                                  </Button>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </div>
                  </section>
                </div>
              </>
            )
          )}
        </DialogContent>
      </Dialog>
      <ReceiptDialog sale={bill} onClose={() => setBill(null)} />
    </>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" }) {
  return (
    <div className="rounded-xl border p-3">
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <p className={cn("tabular mt-0.5 text-xl font-semibold tracking-tight", tone === "bad" && "text-destructive")}>{value}</p>
      {sub && <p className="text-muted-foreground text-xs">{sub}</p>}
    </div>
  );
}
