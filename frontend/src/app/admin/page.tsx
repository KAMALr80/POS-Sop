"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Loader2, PauseCircle, PlayCircle, QrCode } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { PaymentList } from "@/components/admin/payment-list";
import { ChartCard, Columns } from "@/components/charts";
import { FormField, TextField } from "@/components/form";
import { PhaseBadge } from "@/components/order-status";
import { StatTile } from "@/components/stat-tile";
import { EmptyState, ErrorState } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminGet, type AdminOverview, type AdminPlans, adminPost } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { dateText, daysText, money, moneyShort } from "@/lib/money";

const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

export default function AdminHome() {
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => adminGet<AdminOverview>("overview"), refetchInterval: 60_000 });
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} className="flex-1" />;
  return (
    <>
      {d && !d.can_pay && (
        <Alert>
          <QrCode />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            Add your UPI ID or QR first. Until then the shop cannot pay for a plan.
            <Button asChild size="sm">
              <Link href="/admin/setup">Add UPI ID</Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <section aria-label="Payments to check" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Payments to check</h2>
        {d && d.pending.length > 0 ? (
          <PaymentList orders={d.pending} />
        ) : (
          <Card>
            <CardContent>
              <EmptyState icon={CircleCheck} title={d ? "Nothing is waiting" : "Loading"} hint="When the shop pays, it shows here and this page rings." className="py-6" />
            </CardContent>
          </Card>
        )}
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Received this month" value={d ? moneyShort(d.revenue_month) : null} />
        <StatTile label="Received in total" value={d ? moneyShort(d.revenue_total) : null} sub={d && `${d.approved} payment${d.approved === 1 ? "" : "s"}`} />
        <StatTile label="Users in the shop" value={d ? String(d.usage.users) : null} sub={d && `of ${d.state.plan.max_users || "unlimited"}`} />
        <StatTile label="Items in the shop" value={d ? d.usage.items.toLocaleString("en-IN") : null} sub={d && `of ${d.state.plan.max_items ? d.state.plan.max_items.toLocaleString("en-IN") : "unlimited"}`} />
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        {d && <ShopCard d={d} />}
        <ChartCard title="Received per month" query={q} empty={!d?.revenue_total} emptyText="The first approved payment starts this chart." height={220}>
          {() => (
            <Columns
              data={d?.months ?? []}
              x="month"
              y="amount"
              xTick={(m) => monthName(String(m))}
              label="Received per month"
              height={220}
              tip={(m) => ({ title: monthName(m.month), rows: [{ label: "received", value: money(m.amount) }] })}
            />
          )}
        </ChartCard>
      </div>
    </>
  );
}

function ShopCard({ d }: { d: AdminOverview }) {
  const qc = useQueryClient();
  const s = d.state;
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: () => adminGet<AdminPlans>("plans") });
  const [plan, setPlan] = useState("");
  const [days, setDays] = useState("30");
  const [confirm, setConfirm] = useState<"grant" | "suspend" | null>(null);
  const planId = plan || String(s.plan.id);
  const m = useMutation({
    mutationFn: (b: object) => adminPost("subscription", b),
    onSuccess: () => {
      toast.success("Subscription changed");
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (e) => toast.error(errorText(e)),
  });
  const chosen = plans.data?.plans.find((p) => String(p.id) === planId);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {d.has_shop ? d.shop : "Shop not set up yet"} <PhaseBadge phase={s.phase} suspended={s.suspended} />
        </CardTitle>
        <CardDescription>
          {s.trial ? `Trial with every feature, until ${dateText(s.expires_at)}` : `${s.plan.name} plan until ${dateText(s.expires_at)}`}
          {s.days_left > 0 && ` (${daysText(s.days_left)} left)`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-[1fr_90px] gap-3">
          <FormField label="Plan">
            {(id) => (
              <Select value={planId} onValueChange={setPlan}>
                <SelectTrigger id={id} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {plans.data?.plans.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <TextField label="Days" value={days} onChange={setDays} inputMode="numeric" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={m.isPending || !+days} onClick={() => setConfirm("grant")}>
            Give this plan
          </Button>
          <Button variant="outline" disabled={m.isPending || !+days} onClick={() => m.mutate({ action: "extend", days })}>
            {m.isPending && <Loader2 className="animate-spin" />} Add days only
          </Button>
          {s.suspended ? (
            <Button variant="outline" disabled={m.isPending} onClick={() => m.mutate({ action: "resume" })}>
              <PlayCircle /> Resume
            </Button>
          ) : (
            <Button variant="destructive" disabled={m.isPending} onClick={() => setConfirm("suspend")}>
              <PauseCircle /> Put on hold
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">For cash payments, gifts or corrections. Everything here is written to the activity list.</p>
      </CardContent>
      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "grant" ? `Give ${chosen?.name} for ${days} days?` : "Put the shop on hold?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "grant"
                ? "It starts today and replaces the current plan and end date. No payment is recorded."
                : "The shop becomes view-only at once: no billing until you resume it or approve a payment."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={confirm === "suspend" ? "destructive" : "default"}
              onClick={(e) => {
                e.preventDefault();
                m.mutate(confirm === "grant" ? { action: "grant", plan_id: Number(planId), days } : { action: "suspend" });
              }}
            >
              {confirm === "grant" ? "Give plan" : "Put on hold"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
