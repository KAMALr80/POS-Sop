"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, MessageCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MoneyField, TextField } from "@/components/form";
import { ErrorState, TableSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadCsv } from "@/lib/csv";
import { errorText, get, post } from "@/lib/api";
import { money, toPaise, when } from "@/lib/money";
import type { LedgerRow } from "@/lib/types";
import { cn } from "@/lib/utils";

type Kind = "customer" | "supplier";
export interface Party {
  id: number;
  name: string;
  phone: string;
}

const KIND: Record<string, string> = {
  bill: "Credit bill",
  payment: "Payment received",
  return: "Return",
  opening: "Opening balance",
  purchase: "Goods received",
  cancel: "Cancelled",
};
const MODES: Record<Kind, [string, string][]> = {
  customer: [
    ["cash", "Cash"],
    ["upi", "UPI"],
    ["card", "Card"],
  ],
  supplier: [
    ["cash", "Cash"],
    ["upi", "UPI"],
    ["bank", "Bank"],
  ],
};

/** WhatsApp link with a polite reminder (needs internet on the phone that opens it, not on the POS). */
export function whatsappReminder(
  name: string,
  phone: string,
  balance: number,
): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10 || balance <= 0) return null;
  const msg = `Hello ${name}, your outstanding balance is ${money(balance)}. Kindly pay at your convenience. Thank you.`;
  return `https://wa.me/91${digits.slice(-10)}?text=${encodeURIComponent(msg)}`;
}

/** Account of a customer (khata) or supplier: every entry with a running balance, and a payment form. */
export function LedgerDialog({
  kind,
  party,
  onClose,
}: {
  kind: Kind;
  party: Party | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const cust = kind === "customer";
  const key = [kind, "ledger", party?.id];
  const ledger = useQuery({
    queryKey: key,
    queryFn: () => get<LedgerRow[]>(`${kind}s/${party?.id}/ledger`),
    enabled: !!party,
  });
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState("cash");
  const [note, setNote] = useState("");
  const [shownFor, setShownFor] = useState<number | null>(null);
  if (shownFor !== (party?.id ?? null)) {
    setShownFor(party?.id ?? null);
    setAmount("");
    setMode("cash");
    setNote("");
  }

  const rows = useMemo(() => {
    const out: (LedgerRow & { balance: number; what: string })[] = [];
    for (const r of ledger.data ?? []) {
      const what =
        r.kind === "payment" && !cust
          ? "Payment made"
          : (KIND[r.kind] ?? r.kind);
      out.push({
        ...r,
        balance: (out.at(-1)?.balance ?? 0) + r.amount,
        what: `${what}${r.note ? ` · ${r.note}` : ""}${r.mode ? ` (${r.mode})` : ""}`,
      });
    }
    return out;
  }, [ledger.data, cust]);
  const balance = rows.at(-1)?.balance ?? 0;
  const wa =
    party && cust ? whatsappReminder(party.name, party.phone, balance) : null;

  const pay = useMutation({
    mutationFn: () => {
      const p = toPaise(amount);
      if (p === null || p <= 0) throw new Error("Enter the amount in rupees");
      return post<{ balance: number }>(`${kind}s/${party?.id}/payments`, {
        amount: p,
        mode,
        note,
      });
    },
    onSuccess: async (r) => {
      toast.success(
        `${cust ? "Payment received" : "Payment recorded"} · balance ${money(r.balance)}`,
      );
      setAmount("");
      setNote("");
      void qc.invalidateQueries({
        queryKey: [cust ? "customers" : "suppliers"],
      });
      void qc.invalidateQueries({ queryKey: ["shift"] });
      // Keep the button busy until the statement shows the new entry.
      await qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const label = cust
    ? balance < 0
      ? "Advance with shop"
      : "To collect"
    : balance < 0
      ? "Advance paid"
      : "To pay";
  return (
    <Dialog open={!!party} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{party?.name}</DialogTitle>
          <DialogDescription>
            {party?.phone || (cust ? "Customer account" : "Supplier account")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <div
            className={cn(
              "rounded-xl border p-4",
              balance > 0
                ? "bg-destructive/5 border-destructive/20"
                : "bg-muted/40",
            )}
          >
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              {label}
            </p>
            {ledger.isPending ? (
              <div className="bg-muted mt-2 h-8 w-32 animate-pulse rounded" />
            ) : (
              <p
                className={cn(
                  "tabular mt-1 text-3xl font-semibold tracking-tight",
                  balance > 0 && "text-destructive",
                )}
              >
                {money(Math.abs(balance))}
              </p>
            )}
            <div className="mt-4 flex flex-col gap-2">
              {wa && (
                <Button variant="outline" size="sm" asChild>
                  <a href={wa} target="_blank" rel="noopener noreferrer">
                    <MessageCircle /> WhatsApp reminder
                  </a>
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={!rows.length}
                onClick={() =>
                  downloadCsv(
                    `${cust ? "khata" : "supplier"}-${party?.name}.csv`,
                    ["Time", "Detail", "Amount", "Balance", "By"],
                    rows.map((r) => [
                      r.ts,
                      r.what,
                      r.amount / 100,
                      r.balance / 100,
                      r.user,
                    ]),
                  )
                }
              >
                <Download /> Statement CSV
              </Button>
            </div>
          </div>
          <form
            className="grid content-start gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              pay.mutate();
            }}
          >
            <MoneyField
              label={cust ? "Amount received ₹" : "Amount paid ₹"}
              value={amount}
              onChange={setAmount}
            />
            <div className="flex flex-col gap-1.5">
              <Label className="text-[13px]">Mode</Label>
              <Select value={mode} onValueChange={setMode}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MODES[kind].map(([v, l]) => (
                    <SelectItem key={v} value={v}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <TextField
              label="Note"
              value={note}
              onChange={setNote}
              placeholder="Optional"
              className="sm:col-span-2"
            />
            <Button
              type="submit"
              className="sm:col-span-2"
              disabled={pay.isPending}
            >
              {pay.isPending && <Loader2 className="animate-spin" />}{" "}
              {cust ? "Receive payment" : "Record payment"}
            </Button>
          </form>
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border">
          {ledger.isPending ? (
            <TableSkeleton rows={4} cols={4} />
          ) : ledger.isError ? (
            <ErrorState error={ledger.error} retry={() => ledger.refetch()} />
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground py-8 text-center text-sm">
              No entries yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Detail</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="hidden sm:table-cell">By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...rows].reverse().map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {when(r.ts, true)}
                    </TableCell>
                    <TableCell>{r.what}</TableCell>
                    <TableCell
                      className={cn(
                        "tabular text-right",
                        r.amount < 0 && "text-success",
                      )}
                    >
                      {money(r.amount)}
                    </TableCell>
                    <TableCell className="tabular text-right font-medium">
                      {money(r.balance)}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden sm:table-cell">
                      {r.user}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
