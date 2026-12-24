"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MoneyField, TextField } from "@/components/form";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { adminGet, adminPost, adminPut, type Coupon } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { dateText, money, toPaise } from "@/lib/money";

const EMPTY = { code: "", percent: "", flat: "", max_uses: "", valid_to: "" };

export default function CouponsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "coupons"], queryFn: () => adminGet<Coupon[]>("coupons") });
  const [f, setF] = useState(EMPTY);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const done = () => void qc.invalidateQueries({ queryKey: ["admin", "coupons"] });
  const add = useMutation({
    mutationFn: () => {
      const flat = toPaise(f.flat);
      if (flat === null || flat < 0) throw new Error("Amount off: enter a number such as 200");
      return adminPost("coupons", { ...f, flat });
    },
    onSuccess: () => {
      toast.success("Coupon added");
      setF(EMPTY);
      done();
    },
  });
  const toggle = useMutation({
    mutationFn: (c: Coupon) => adminPut(`coupons/${c.id}`, { ...c, active: !c.active }),
    onSuccess: done,
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>New coupon</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-2 items-start gap-3 md:grid-cols-5"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            <TextField label="Code" value={f.code} onChange={(v) => set("code")(v.toUpperCase())} required maxLength={20} placeholder="DIWALI10" className="max-md:col-span-2" />
            <TextField label="Percent off" value={f.percent} onChange={set("percent")} inputMode="numeric" placeholder="10" />
            <MoneyField label="or ₹ off" value={f.flat} onChange={set("flat")} />
            <TextField label="How many uses" value={f.max_uses} onChange={set("max_uses")} inputMode="numeric" placeholder="no limit" />
            <TextField label="Valid till" type="date" value={f.valid_to} onChange={set("valid_to")} />
            {add.isError && (
              <Alert variant="destructive" className="col-span-2 md:col-span-5">
                <AlertDescription>{errorText(add.error)}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" className="max-md:col-span-2 md:col-span-1" disabled={add.isPending}>
              {add.isPending && <Loader2 className="animate-spin" />} Add coupon
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          {q.isPending ? (
            <TableSkeleton rows={3} cols={3} />
          ) : q.isError ? (
            <ErrorState error={q.error} retry={() => q.refetch()} />
          ) : !q.data.length ? (
            <EmptyState icon={BadgePercent} title="No coupons yet" />
          ) : (
            <ul className="divide-y">
              {q.data.map((c) => (
                <li key={c.id} className="flex items-center gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono font-semibold">{c.code}</p>
                    <p className="text-muted-foreground text-xs">
                      {c.percent ? `${c.percent}% off` : `${money(c.flat)} off`} · used {c.used}
                      {c.max_uses ? ` of ${c.max_uses}` : ""}
                      {c.valid_to && ` · till ${dateText(c.valid_to)}`}
                    </p>
                  </div>
                  <Label className="text-muted-foreground flex items-center gap-2 text-xs font-normal">
                    {c.active ? "On" : "Off"} <Switch checked={c.active} disabled={toggle.isPending} onCheckedChange={() => toggle.mutate(c)} aria-label={`${c.code} on or off`} />
                  </Label>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
