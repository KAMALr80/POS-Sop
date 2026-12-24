"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormField } from "@/components/form";
import { OrderBadge } from "@/components/order-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { adminPost } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { money, when } from "@/lib/money";
import type { SubscriptionOrder } from "@/lib/types";
import { cn } from "@/lib/utils";

const REASONS = ["Money not received", "Wrong amount paid", "UTR not found in my bank"];

export function PaymentList({ orders }: { orders: SubscriptionOrder[] }) {
  const [ask, setAsk] = useState<{ o: SubscriptionOrder; ok: boolean } | null>(null);
  return (
    <>
      <ul className="flex flex-col gap-3">
        {orders.map((o) => (
          <li key={o.id}>
            <Card className={cn("py-4", o.status === "submitted" && "ring-warning ring-2")}>
              <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4">
                <div className="min-w-0 flex-1 basis-56">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular text-xl font-semibold tracking-tight">{money(o.amount)}</span>
                    <OrderBadge status={o.status} />
                  </div>
                  <p className="text-sm">
                    {o.plan_name} for {o.period_days} days
                    {o.credit > 0 && <span className="text-muted-foreground"> · {money(o.credit)} credit used</span>}
                    {o.coupon_code && <span className="text-muted-foreground"> · coupon {o.coupon_code}</span>}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {o.invoice_no ?? o.order_no} · {o.user_name} · {when(o.submitted_at, true)}
                  </p>
                </div>
                <div className="basis-44">
                  <p className="text-muted-foreground text-xs">UTR</p>
                  <p className="tabular font-mono text-[15px] font-medium tracking-wide select-all">{o.utr || "none, nothing to pay"}</p>
                  {o.note && <p className="text-muted-foreground mt-0.5 text-xs break-words">“{o.note}”</p>}
                  {o.reason && <p className="text-destructive mt-0.5 text-xs">{o.reason}</p>}
                </div>
                {o.status === "submitted" && (
                  <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
                    <Button className="h-10" onClick={() => setAsk({ o, ok: true })}>
                      <Check /> Approve
                    </Button>
                    <Button className="h-10" variant="destructive" onClick={() => setAsk({ o, ok: false })}>
                      <X /> Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Decide key={ask ? `${ask.o.id}${ask.ok}` : "none"} ask={ask} onClose={() => setAsk(null)} />
    </>
  );
}

function Decide({ ask, onClose }: { ask: { o: SubscriptionOrder; ok: boolean } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => adminPost(`payments/${ask?.o.id}/${ask?.ok ? "approve" : "reject"}`, ask?.ok ? {} : { reason }),
    onSuccess: () => {
      toast.success(ask?.ok ? `${ask.o.plan_name} is on` : "Payment rejected. The shop sees your reason.");
      void qc.invalidateQueries({ queryKey: ["admin"] });
      onClose();
    },
  });
  if (!ask) return null;
  const { o, ok } = ask;
  return (
    <Dialog open onOpenChange={(x) => !x && !m.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ok ? `Approve ${money(o.amount)}?` : `Reject ${money(o.amount)}?`}</DialogTitle>
          <DialogDescription>
            {!ok
              ? "The plan stays as it is and the shop can send the payment again."
              : o.amount > 0
                ? `First find this payment in your bank or UPI app: ${money(o.amount)}, UTR ${o.utr}. This app cannot check it for you. Then the ${o.plan_name} plan switches on at once.`
                : `Nothing to pay on this order. The ${o.plan_name} plan switches on at once.`}
          </DialogDescription>
        </DialogHeader>
        {!ok && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <Button key={r} type="button" size="sm" variant={reason === r ? "default" : "outline"} onClick={() => setReason(r)}>
                  {r}
                </Button>
              ))}
            </div>
            <FormField label="Reason the shop will see">{(id) => <Textarea id={id} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />}</FormField>
          </div>
        )}
        {m.isError && (
          <Alert variant="destructive">
            <AlertDescription>{errorText(m.error)}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={m.isPending}>
            Cancel
          </Button>
          <Button variant={ok ? "default" : "destructive"} onClick={() => m.mutate()} disabled={m.isPending || (!ok && !reason.trim())}>
            {m.isPending && <Loader2 className="animate-spin" />} {ok ? (o.amount > 0 ? "Money received, approve" : "Approve") : "Reject payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
