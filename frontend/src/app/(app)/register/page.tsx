"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock, Trash2, Unlock, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MoneyField, TextField } from "@/components/form";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { del, errorText, get, post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money, monthStart, toPaise, today, when } from "@/lib/money";
import type { Expense, Shift } from "@/lib/types";
import { cn } from "@/lib/utils";

const EXPENSE_CATEGORIES: [string, string][] = [
  ["refreshments", "Tea & refreshments"],
  ["transport", "Transport"],
  ["electricity", "Electricity"],
  ["rent", "Rent"],
  ["salary", "Salary"],
  ["repair", "Repair"],
  ["other", "Other"],
];
const CAT = Object.fromEntries(EXPENSE_CATEGORIES);
const MODES: [string, string][] = [
  ["cash", "Cash from drawer"],
  ["upi", "UPI"],
  ["bank", "Bank"],
];
const ROWS: [string, keyof NonNullable<Shift["cash"]>][] = [
  ["Opening cash", "opening"],
  ["Cash sales", "sales"],
  ["Credit collected in cash", "udhaar"],
  ["Cash refunds", "returns"],
  ["Paid to suppliers", "supplier"],
  ["Expenses from drawer", "expenses"],
];

function amountOrError(text: string, name: string, min = 0): number {
  const p = toPaise(text);
  if (p === null || p < min) throw new Error(`${name}: enter an amount in rupees`);
  return p;
}

export default function RegisterPage() {
  const qc = useQueryClient();
  const shift = useQuery({ queryKey: ["shift"], queryFn: () => get<{ current: Shift | null; history: Shift[] }>("shift") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["shift"] });

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader title="Cash register" description="Open the drawer in the morning, close it at night. Every rupee in and out of your drawer is counted here." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {shift.isPending ? (
          <Card>
            <CardContent className="space-y-3">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-40" />
            </CardContent>
          </Card>
        ) : shift.isError ? (
          <Card>
            <ErrorState error={shift.error} retry={() => shift.refetch()} />
          </Card>
        ) : shift.data.current ? (
          <OpenShift shift={shift.data.current} onDone={refresh} />
        ) : (
          <OpenForm onDone={refresh} />
        )}
        <ExpenseCard onSaved={refresh} />
      </div>
      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle>Closed registers</CardTitle>
          <CardDescription>Cash expected against cash counted at closing.</CardDescription>
        </CardHeader>
        {shift.isPending ? (
          <TableSkeleton rows={3} />
        ) : shift.isError ? null : shift.data.history.length === 0 ? (
          <EmptyState icon={Lock} title="No closed registers yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Cashier</TableHead>
                <TableHead>Opened</TableHead>
                <TableHead>Closed</TableHead>
                <TableHead className="text-right">Expected</TableHead>
                <TableHead className="text-right">Counted</TableHead>
                <TableHead className="text-right">Difference</TableHead>
                <TableHead className="hidden pr-4 md:table-cell">Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shift.data.history.map((x) => {
                const diff = (x.counted ?? 0) - (x.expected ?? 0);
                return (
                  <TableRow key={x.id}>
                    <TableCell className="pl-4 font-medium">{x.user}</TableCell>
                    <TableCell className="text-muted-foreground">{when(x.opened)}</TableCell>
                    <TableCell className="text-muted-foreground">{when(x.closed)}</TableCell>
                    <TableCell className="tabular text-right">{money(x.expected ?? 0)}</TableCell>
                    <TableCell className="tabular text-right">{money(x.counted ?? 0)}</TableCell>
                    <TableCell className="text-right">
                      {diff === 0 ? (
                        <Badge variant="secondary" className="text-success font-normal">
                          Matches
                        </Badge>
                      ) : (
                        <span className={cn("tabular font-medium", diff < 0 ? "text-destructive" : "text-warning")}>
                          {diff > 0 ? "+" : ""}
                          {money(diff)} {diff < 0 ? "short" : "over"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden pr-4 md:table-cell">{x.note}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function OpenForm({ onDone }: { onDone: () => void }) {
  const [opening, setOpening] = useState("");
  const open = useMutation({
    mutationFn: () => post("shift/open", { opening: amountOrError(opening, "Opening cash") }),
    onSuccess: () => {
      toast.success("Register opened");
      onDone();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="text-muted-foreground size-4" /> My register is closed
        </CardTitle>
        <CardDescription>At the start of the day, count the cash in the drawer and enter it.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            open.mutate();
          }}
        >
          <MoneyField label="Opening cash ₹" value={opening} onChange={setOpening} className="flex-1" autoFocus />
          <Button type="submit" disabled={open.isPending}>
            {open.isPending ? <Loader2 className="animate-spin" /> : <Unlock />} Open register
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function OpenShift({ shift, onDone }: { shift: Shift; onDone: () => void }) {
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const c = shift.cash;
  const close = useMutation({
    mutationFn: () => post<{ expected: number; counted: number; difference: number }>("shift/close", { counted: amountOrError(counted, "Counted cash"), note }),
    onSuccess: (r) => {
      if (r.difference) toast.warning(`Difference ${money(r.difference)} (${r.difference > 0 ? "over" : "short"})`);
      else toast.success("Register closed. Cash matches.");
      setCounted("");
      setNote("");
      onDone();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const typed = toPaise(counted);
  const diff = typed !== null && counted.trim() && c ? typed - c.expected : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="bg-success size-2 rounded-full" /> My register is open
        </CardTitle>
        <CardDescription>Opened {when(shift.opened)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {c && (
          <dl className="divide-y rounded-lg border text-sm">
            {ROWS.map(([label, k]) => (
              <div key={k} className="flex justify-between px-3 py-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className={cn("tabular", c[k] < 0 && "text-destructive")}>{money(c[k])}</dd>
              </div>
            ))}
            <div className="bg-muted/50 flex justify-between px-3 py-2.5 font-semibold">
              <dt>Cash expected in drawer</dt>
              <dd className="tabular">{money(c.expected)}</dd>
            </div>
          </dl>
        )}
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            close.mutate();
          }}
        >
          <MoneyField
            label="Counted cash ₹"
            value={counted}
            onChange={setCounted}
            hint={diff === null ? "Count the drawer and enter the total." : diff === 0 ? "Matches the expected cash." : `${money(Math.abs(diff))} ${diff < 0 ? "short" : "over"}`}
          />
          <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" />
          <Button type="submit" variant="secondary" className="sm:col-span-2" disabled={close.isPending}>
            {close.isPending ? <Loader2 className="animate-spin" /> : <Lock />} Close register
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ExpenseCard({ onSaved }: { onSaved: () => void }) {
  const qc = useQueryClient();
  const { isOwner } = useAuth();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("refreshments");
  const [mode, setMode] = useState("cash");
  const [note, setNote] = useState("");
  const from = monthStart();
  const to = today();
  const list = useQuery({ queryKey: ["expenses", from, to], queryFn: () => get<Expense[]>(`expenses?from=${from}&to=${to}`) });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["expenses"] });
    onSaved();
  };
  const save = useMutation({
    mutationFn: () => post("expenses", { amount: amountOrError(amount, "Amount", 1), category, mode, note }),
    onSuccess: () => {
      toast.success("Expense saved");
      setAmount("");
      setNote("");
      done();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => del(`expenses/${id}`),
    onSuccess: () => {
      toast.success("Expense deleted");
      done();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const total = (list.data ?? []).reduce((a, e) => a + e.amount, 0);

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wallet className="text-muted-foreground size-4" /> Record an expense
        </CardTitle>
        <CardDescription>Cash expenses are taken out of the expected drawer cash.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <MoneyField label="Amount ₹" value={amount} onChange={setAmount} />
          <div className="flex flex-col gap-1.5">
            <Label className="text-[13px]">Category</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPENSE_CATEGORIES.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-[13px]">Paid by</Label>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODES.map(([v, l]) => (
                  <SelectItem key={v} value={v}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <TextField label="Note" value={note} onChange={setNote} placeholder="Optional" />
          <Button type="submit" className="sm:col-span-2" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save expense
          </Button>
        </form>
        <div className="flex items-baseline justify-between border-t pt-3">
          <h3 className="text-sm font-medium">This month</h3>
          <span className="tabular text-sm font-semibold">{money(total)}</span>
        </div>
        {list.isPending ? (
          <TableSkeleton rows={3} cols={3} />
        ) : list.isError ? (
          <ErrorState error={list.error} retry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState icon={Wallet} title="No expenses this month" className="py-6" />
        ) : (
          <div className="max-h-80 overflow-y-auto">
            <Table>
              <TableBody>
                {list.data.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="pl-0">
                      <div className="font-medium">{CAT[e.category] ?? e.category}</div>
                      <div className="text-muted-foreground text-xs">
                        {when(e.ts)} · {e.mode} · {e.user}
                        {e.note && ` · ${e.note}`}
                      </div>
                    </TableCell>
                    <TableCell className="tabular text-right font-medium">{money(e.amount)}</TableCell>
                    {isOwner && (
                      <TableCell className="w-10 pr-0">
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label="Delete expense" className="text-muted-foreground hover:text-destructive">
                              <Trash2 />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete this expense?</AlertDialogTitle>
                              <AlertDialogDescription>
                                {CAT[e.category] ?? e.category} of {money(e.amount)}. The deletion is written to the audit log.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Keep</AlertDialogCancel>
                              <AlertDialogAction variant="destructive" onClick={() => remove.mutate(e.id)}>
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
