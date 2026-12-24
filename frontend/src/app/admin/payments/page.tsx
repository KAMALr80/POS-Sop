"use client";

import { useQuery } from "@tanstack/react-query";
import { ReceiptIndianRupee } from "lucide-react";
import { useState } from "react";
import { PaymentList } from "@/components/admin/payment-list";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { adminGet, type PaymentFilter } from "@/lib/admin";
import type { SubscriptionOrder } from "@/lib/types";
import { cn } from "@/lib/utils";

const FILTERS: [PaymentFilter, string][] = [
  ["all", "All"],
  ["submitted", "To check"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
];

export default function PaymentsPage() {
  const [f, setF] = useState<PaymentFilter>("all");
  const q = useQuery({ queryKey: ["admin", "payments", f], queryFn: () => adminGet<SubscriptionOrder[]>(`payments${f === "all" ? "" : `?status=${f}`}`) });
  return (
    <>
      <p className="text-muted-foreground text-sm">
        A UPI payment cannot be checked by software. Match the amount and the UTR in your own bank or UPI app, then approve.
      </p>
      <div className="bg-muted flex w-fit rounded-lg p-0.5 max-sm:w-full" role="group" aria-label="Show">
        {FILTERS.map(([k, label]) => (
          <Button key={k} variant="ghost" size="sm" aria-pressed={f === k} className={cn("h-9 max-sm:flex-1", f === k ? "bg-background hover:bg-background shadow-xs" : "text-muted-foreground")} onClick={() => setF(k)}>
            {label}
          </Button>
        ))}
      </div>
      {q.isPending ? (
        <TableSkeleton rows={4} cols={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : q.data.length ? (
        <PaymentList orders={q.data} />
      ) : (
        <EmptyState icon={ReceiptIndianRupee} title="No payments here" />
      )}
    </>
  );
}
