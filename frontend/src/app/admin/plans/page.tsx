"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MoneyField, TextField } from "@/components/form";
import { ErrorState, TableSkeleton } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { adminGet, type AdminPlans, adminPost, adminPut } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { money, rupeesText, toPaise } from "@/lib/money";
import { limitText } from "@/lib/subscription";
import type { FeatureKey, Plan } from "@/lib/types";

export default function PlansPage() {
  const q = useQuery({ queryKey: ["admin", "plans"], queryFn: () => adminGet<AdminPlans>("plans") });
  const [edit, setEdit] = useState<Plan | "new" | null>(null);
  if (q.isPending) return <TableSkeleton rows={5} cols={3} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground max-w-xl text-sm">What each plan costs and switches on. A change applies at once to a shop already on that plan.</p>
        <Button onClick={() => setEdit("new")}>
          <Plus /> New plan
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {d.plans.map((p) => (
          <Card key={p.id} className={p.active ? "" : "opacity-70"}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                {p.name}
                {p.id === d.current && <Badge>In use</Badge>}
                {p.popular && <Badge variant="secondary">Popular</Badge>}
                {!p.active && <Badge variant="outline">Hidden</Badge>}
              </CardTitle>
              <CardDescription>
                <span className="text-foreground text-xl font-semibold">{money(p.price)}</span> for {p.period_days} days
              </CardDescription>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => setEdit(p)}>
                  <Pencil /> Edit
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              <p>
                {limitText(p.max_counters, "counter", "counters")}, {limitText(p.max_users, "user", "users").toLowerCase()}, {limitText(p.max_items, "item", "items").toLowerCase()}
              </p>
              <p className="text-muted-foreground">
                {p.features.length === d.features.length ? "Every feature" : p.features.length ? d.features.filter((f) => p.features.includes(f.key)).map((f) => f.label).join(", ") : "Billing, items and customers only"}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
      {edit && <PlanForm key={edit === "new" ? "new" : edit.id} plan={edit === "new" ? null : edit} d={d} onClose={() => setEdit(null)} />}
    </>
  );
}

function PlanForm({ plan: p, d, onClose }: { plan: Plan | null; d: AdminPlans; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: p?.name ?? "",
    tagline: p?.tagline ?? "",
    price: rupeesText(p?.price ?? 0),
    period_days: String(p?.period_days ?? 365),
    max_users: String(p?.max_users ?? 0),
    max_items: String(p?.max_items ?? 0),
    max_counters: String(p?.max_counters ?? 0),
    level: String(p?.level ?? Math.max(0, ...d.plans.map((x) => x.level)) + 1),
  });
  const [features, setFeatures] = useState<FeatureKey[]>(p?.features ?? []);
  const [popular, setPopular] = useState(p?.popular ?? false);
  const [active, setActive] = useState(p?.active ?? true);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      const price = toPaise(f.price);
      if (price === null || price < 0) throw new Error("Price: enter an amount such as 999");
      const body = { ...f, price, features, popular, active };
      return p ? adminPut(`plans/${p.id}`, body) : adminPost("plans", body);
    },
    onSuccess: () => {
      toast.success("Plan saved");
      void qc.invalidateQueries({ queryKey: ["admin"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{p ? `Edit ${p.name}` : "New plan"}</DialogTitle>
          <DialogDescription>In every plan: {d.always.join("; ")}.</DialogDescription>
        </DialogHeader>
        <form
          id="plan-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <TextField label="Name" value={f.name} onChange={set("name")} required maxLength={30} className="col-span-2" />
            <MoneyField label="Price ₹, GST included" value={f.price} onChange={set("price")} />
            <TextField label="Valid for (days)" value={f.period_days} onChange={set("period_days")} inputMode="numeric" required />
            <TextField label="One line about it" value={f.tagline} onChange={set("tagline")} maxLength={80} className="col-span-2 sm:col-span-4" />
            <TextField label="Users" value={f.max_users} onChange={set("max_users")} inputMode="numeric" hint="0 = no limit" />
            <TextField label="Items" value={f.max_items} onChange={set("max_items")} inputMode="numeric" hint="0 = no limit" />
            <TextField label="Counters a day" value={f.max_counters} onChange={set("max_counters")} inputMode="numeric" hint="0 = no limit" />
            <TextField label="Level" value={f.level} onChange={set("level")} inputMode="numeric" hint="Bigger = higher plan" />
          </div>
          <fieldset className="rounded-xl border p-4">
            <legend className="px-1 text-sm font-medium">Features</legend>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {d.features.map((x) => (
                <Label key={x.key} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-normal">
                  <Checkbox checked={features.includes(x.key)} onCheckedChange={(on) => setFeatures((l) => (on === true ? [...l, x.key] : l.filter((k) => k !== x.key)))} />
                  {x.label}
                </Label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Label className="flex items-center justify-between rounded-lg border p-3 text-sm font-normal">
              Mark as “Most popular” <Switch checked={popular} onCheckedChange={setPopular} />
            </Label>
            <Label className="flex items-center justify-between rounded-lg border p-3 text-sm font-normal">
              Shown to the shop <Switch checked={active} onCheckedChange={setActive} />
            </Label>
          </div>
          {save.isError && (
            <Alert variant="destructive">
              <AlertDescription>{errorText(save.error)}</AlertDescription>
            </Alert>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="plan-form" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save plan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
