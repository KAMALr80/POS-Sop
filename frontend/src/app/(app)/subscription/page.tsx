"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, Check, Clock, Crown, FileText, Minus, Phone, ReceiptText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { OrderBadge, PhaseBadge } from "@/components/order-status";
import { PageHeader } from "@/components/page-header";
import { PayDialog, WhatsAppButton } from "@/components/pay-dialog";
import { EmptyState, ErrorState } from "@/components/states";
import { SubscriptionInvoiceDoc } from "@/components/subscription-invoice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorText, get } from "@/lib/api";
import { dateText, daysText, money, moneyShort } from "@/lib/money";
import { printNode } from "@/lib/print";
import { limitText, periodText } from "@/lib/subscription";
import type { Plan, SubscriptionInvoice, SubscriptionOrder, SubscriptionOverview } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function SubscriptionPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["subscription", "overview"],
    queryFn: () => get<SubscriptionOverview>("subscription/overview"),
    refetchInterval: (x) => (x.state.data?.open?.status === "submitted" ? 10_000 : false),
  });
  const [buying, setBuying] = useState<Plan | null>(null);
  const [resume, setResume] = useState<SubscriptionOrder | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["subscription"] });

  if (q.isPending)
    return (
      <div className="flex flex-col gap-5 p-4 md:p-6">
        <Skeleton className="h-32" />
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-96" />
          ))}
        </div>
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} className="flex-1" />;
  const d = q.data;
  const waiting = d.open?.status === "submitted" ? d.open : null;
  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader title="Subscription" description="Your plan, what it includes, and your payments." />
      <Current d={d} />
      {waiting && <Waiting order={waiting} d={d} onEdit={() => setResume(waiting)} />}
      <section aria-label="Plans" className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {d.plans.map((p) => (
          <PlanCard key={p.id} plan={p} d={d} disabled={!!waiting} onChoose={() => setBuying(p)} />
        ))}
      </section>
      <History orders={d.orders} />
      <PayDialog
        plan={buying}
        order={resume}
        overview={d}
        onClose={() => {
          setBuying(null);
          setResume(null);
          refresh();
        }}
        onPaid={refresh}
      />
    </div>
  );
}

function Usage({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="tabular mt-0.5 text-sm font-semibold">
        {used.toLocaleString("en-IN")} <span className="text-muted-foreground font-normal">of {max ? max.toLocaleString("en-IN") : "unlimited"}</span>
      </p>
      {max > 0 && (
        <div className="bg-muted mt-1.5 h-1.5 overflow-hidden rounded-full">
          <div className={cn("h-full rounded-full", pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.max(pct, 2)}%` }} />
        </div>
      )}
    </div>
  );
}

function Current({ d }: { d: SubscriptionOverview }) {
  const { state: s, usage } = d;
  const when =
    s.phase === "locked"
      ? s.suspended
        ? "On hold by your POS provider"
        : `Ended on ${dateText(s.expires_at)}`
      : s.phase === "grace"
        ? `Ended on ${dateText(s.expires_at)}. Billing works for ${daysText(s.grace_left)} more`
        : `${s.trial ? "Free until" : "Valid until"} ${dateText(s.expires_at)} (${daysText(s.days_left)} left)`;
  return (
    <Card>
      <CardContent className="grid gap-5 md:grid-cols-[1.1fr_1.4fr] md:items-center">
        <div className="flex items-center gap-4">
          <span className="bg-primary/12 text-primary grid size-12 shrink-0 place-items-center rounded-2xl">
            <Crown className="size-6" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xl font-semibold tracking-tight">{s.trial ? "Free trial" : s.plan.name}</p>
              {!s.trial && <PhaseBadge phase={s.phase} suspended={s.suspended} />}
            </div>
            <p className="text-muted-foreground mt-0.5 text-sm">{when}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 border-t pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <Usage label="Users" used={usage.users} max={s.plan.max_users} />
          <Usage label="Items" used={usage.items} max={s.plan.max_items} />
          <Usage label="Counters today" used={usage.counters} max={s.plan.max_counters} />
        </div>
      </CardContent>
    </Card>
  );
}

function Waiting({ order, d, onEdit }: { order: SubscriptionOrder; d: SubscriptionOverview; onEdit: () => void }) {
  return (
    <Card className="ring-warning/50">
      <CardContent className="flex flex-wrap items-center gap-4">
        <span className="bg-warning/20 grid size-11 shrink-0 place-items-center rounded-full">
          <Clock className="size-5" />
        </span>
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-semibold">
            {money(order.amount)} for {order.plan_name} is waiting for approval
          </p>
          <p className="text-muted-foreground text-sm">
            {order.utr ? `UTR ${order.utr}. ` : ""}The plan switches on by itself once your provider has checked the payment.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          {d.contact.phone && (
            <Button asChild variant="outline">
              <a href={`tel:${d.contact.phone}`}>
                <Phone /> Call
              </a>
            </Button>
          )}
          <WhatsAppButton order={order} overview={d} />
          {order.amount > 0 && (
            <Button variant="ghost" onClick={onEdit}>
              Correct UTR
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function PlanCard({ plan: p, d, disabled, onChoose }: { plan: Plan; d: SubscriptionOverview; disabled: boolean; onChoose: () => void }) {
  const cur = d.state;
  const here = !cur.trial && cur.plan.id === p.id;
  const running = !cur.trial && cur.days_left > 0;
  const lower = running && p.level < cur.plan.level;
  const label = here ? "Renew" : running ? "Upgrade" : "Choose";
  return (
    <Card className={cn("relative gap-4 overflow-visible", p.popular && "ring-primary ring-2")}>
      {p.popular && <Badge className="absolute -top-2.5 left-4">Most popular</Badge>}
      <CardHeader className="gap-1">
        <CardTitle className="flex items-center justify-between text-lg">
          {p.name}
          {here && <Badge variant="secondary">Your plan</Badge>}
        </CardTitle>
        <p className="text-muted-foreground min-h-5 text-sm">{p.tagline}</p>
        <p className="mt-2">
          <span className="text-3xl font-semibold tracking-tight">{p.price % 100 ? money(p.price) : moneyShort(p.price)}</span>
          <span className="text-muted-foreground text-sm"> for {/^\d/.test(periodText(p.period_days)) ? periodText(p.period_days) : `1 ${periodText(p.period_days)}`}</span>
        </p>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <Button className="h-11 w-full" variant={p.popular || here ? "default" : "outline"} disabled={disabled || lower} onClick={onChoose}>
          {label}
        </Button>
        {lower && <p className="text-muted-foreground -mt-2 text-xs">Available after your {cur.plan.name} plan ends.</p>}
        <ul className="flex flex-col gap-2 text-sm">
          {[limitText(p.max_counters, "counter", "counters"), limitText(p.max_users, "user", "users"), limitText(p.max_items, "item", "items")].map((t) => (
            <Line key={t} on bold>
              {t}
            </Line>
          ))}
          {d.always.map((t) => (
            <Line key={t} on>
              {t}
            </Line>
          ))}
          {d.features.map((f) => (
            <Line key={f.key} on={p.features.includes(f.key)}>
              {f.label}
            </Line>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Line({ on, bold, children }: { on: boolean; bold?: boolean; children: React.ReactNode }) {
  return (
    <li className={cn("flex gap-2", !on && "text-muted-foreground/70", bold && "font-medium")}>
      {on ? <Check className="text-success mt-0.5 size-4 shrink-0" aria-label="Included" /> : <Minus className="mt-0.5 size-4 shrink-0" aria-label="Not included" />}
      {children}
    </li>
  );
}

function History({ orders }: { orders: SubscriptionOrder[] }) {
  const print = async (id: number) => {
    try {
      const inv = await get<SubscriptionInvoice>(`subscription/orders/${id}/invoice`);
      printNode(<SubscriptionInvoiceDoc inv={inv} />, "@page { size: A4; margin: 16mm; }");
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <Card className="gap-2">
      <CardHeader>
        <CardTitle className="text-base">Payments</CardTitle>
      </CardHeader>
      <CardContent>
        {orders.length === 0 ? (
          <EmptyState icon={ReceiptText} title="No payments yet" className="py-6" />
        ) : (
          <ul className="divide-y">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium">
                    {o.plan_name} <span className="text-muted-foreground font-normal">for {o.period_days} days</span>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {dateText(o.submitted_at ?? o.created_at)} · {o.invoice_no ?? o.order_no}
                    {o.utr && ` · UTR ${o.utr}`}
                  </p>
                  {o.coupon_code && (
                    <p className="text-muted-foreground flex items-center gap-1 text-xs">
                      <BadgePercent className="size-3" /> {o.coupon_code}, {money(o.discount)} off
                    </p>
                  )}
                  {o.reason && <p className="text-destructive text-xs">{o.reason}</p>}
                </div>
                <OrderBadge status={o.status} />
                <span className="tabular min-w-24 text-right font-semibold">{money(o.amount)}</span>
                {o.status === "approved" && (
                  <Button variant="outline" size="sm" onClick={() => void print(o.id)}>
                    <FileText /> Invoice
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
