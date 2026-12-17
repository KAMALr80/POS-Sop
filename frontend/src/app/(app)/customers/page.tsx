"use client";

import { BookOpen, History, MessageCircle, Pencil, Plus, Search, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { CustomerForm } from "@/components/customer-form";
import { CustomerProfileDialog } from "@/components/customer-profile";
import { LedgerDialog, type Party, whatsappReminder } from "@/components/ledger-dialog";
import { PageHeader } from "@/components/page-header";
import { StatTile } from "@/components/stat-tile";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { dateText, money } from "@/lib/money";
import { useCustomers } from "@/lib/queries";
import type { Customer } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function CustomersPage() {
  const customers = useCustomers();
  const [q, setQ] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [editing, setEditing] = useState<Customer | null | "new">(null);
  const [ledger, setLedger] = useState<Party | null>(null);
  const [profile, setProfile] = useState<number | null>(null);

  const all = useMemo(() => [...(customers.data ?? [])].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)), [customers.data]);
  const list = useMemo(() => {
    const w = q.toLowerCase().trim();
    return all.filter((c) => (!dueOnly || c.balance > 0) && (!w || `${c.name} ${c.phone}`.toLowerCase().includes(w)));
  }, [all, q, dueOnly]);
  const due = all.filter((c) => c.balance > 0);
  const toCollect = due.reduce((a, c) => a + c.balance, 0);

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Customers"
        description="Credit accounts (khata), payments received and what each customer buys."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New customer
          </Button>
        }
      />
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile label="Customers" value={customers.isPending ? null : String(all.length)} />
        <StatTile label="To collect" value={customers.isPending ? null : money(toCollect)} tone={toCollect > 0 ? "bad" : undefined} />
        <StatTile label="Customers who owe" value={customers.isPending ? null : String(due.length)} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input className="h-9 pl-9" placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Switch checked={dueOnly} onCheckedChange={setDueOnly} /> Only those who owe
        </Label>
      </div>
      <Card className="gap-0 overflow-hidden py-0 max-md:rounded-2xl">
        {customers.isPending ? (
          <TableSkeleton />
        ) : customers.isError ? (
          <ErrorState error={customers.error} retry={() => customers.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Users}
            title={all.length ? "No customer matches" : "No customers yet"}
            hint={all.length ? undefined : "Add regular customers to sell on credit, give points and see what they buy."}
          />
        ) : (
          <Table>
            <TableHeader className="max-md:hidden">
              <TableRow className="bg-muted/40">
                <TableHead className="pl-4">Customer</TableHead>
                <TableHead className="hidden md:table-cell">Last entry</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Credit limit</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead className="pr-4 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.slice(0, 500).map((c) => {
                const wa = whatsappReminder(c.name, c.phone, c.balance);
                return (
                  <TableRow key={c.id}>
                    <TableCell className="pl-4">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-muted-foreground text-xs">{c.phone}</div>
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden md:table-cell">{dateText(c.last)}</TableCell>
                    <TableCell className="tabular text-muted-foreground hidden text-right lg:table-cell">{c.credit_limit ? money(c.credit_limit) : "–"}</TableCell>
                    <TableCell className={cn("tabular text-right font-semibold", c.balance > 0 && "text-destructive", c.balance < 0 && "text-success")}>
                      {money(Math.abs(c.balance))}
                      {c.balance < 0 && <span className="text-muted-foreground ml-1 text-xs font-normal">advance</span>}
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" onClick={() => setLedger(c)}>
                          <BookOpen /> <span className="hidden sm:inline">Ledger / Receive</span>
                        </Button>
                        {wa && (
                          <IconAction label="WhatsApp reminder">
                            <a href={wa} target="_blank" rel="noopener noreferrer">
                              <MessageCircle />
                            </a>
                          </IconAction>
                        )}
                        <IconAction label="Purchase history" onClick={() => setProfile(c.id)}>
                          <History />
                        </IconAction>
                        <IconAction label="Edit" onClick={() => setEditing(c)}>
                          <Pencil />
                        </IconAction>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <CustomerForm open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} customer={editing === "new" ? null : editing} />
      <LedgerDialog kind="customer" party={ledger} onClose={() => setLedger(null)} />
      <CustomerProfileDialog customerId={profile} onClose={() => setProfile(null)} />
    </div>
  );
}

function IconAction({ label, onClick, children }: { label: string; onClick?: () => void; children: React.ReactNode }) {
  const isLink = !onClick;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} asChild={isLink}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
