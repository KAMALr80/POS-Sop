"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Clock, Crown, Lock, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { dateText, daysText } from "@/lib/money";
import { useSubscription } from "@/lib/subscription";
import { cn } from "@/lib/utils";

/** The strip under the title bar: trial, renewal, waiting for approval, view-only. */
export function PlanBanner() {
  const { data: s } = useSubscription();
  const { isOwner } = useAuth();
  const pathname = usePathname();
  const qc = useQueryClient();
  const before = useRef<string | null>(null);

  // an approval arrived: say so and reload what the old plan had hidden
  const now = s ? `${s.waiting}|${s.phase}|${s.plan_name}|${s.expires_at}` : null;
  useEffect(() => {
    if (!s || !now) return;
    if (before.current?.startsWith("true|") && !s.waiting && !s.rejected) {
      toast.success(`Payment approved. Your ${s.plan_name} plan is on.`);
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "subscription" });
    }
    before.current = now;
  }, [now, s, qc]);

  if (!s) return null;
  let text = "";
  let tone: "bad" | "warn" | "info" = "info";
  if (s.phase === "locked") {
    tone = "bad";
    text = s.suspended
      ? "Your subscription is on hold. The shop is view-only: please contact your POS provider."
      : "Your subscription has ended. The shop is view-only until it is renewed; all your data is safe.";
  } else if (s.waiting) text = "Payment sent. Your plan switches on as soon as it is approved.";
  else if (s.rejected && isOwner) {
    tone = "bad";
    text = `Payment ${s.rejected.order_no} was not approved: ${s.rejected.reason}`;
  } else if (s.phase === "grace") {
    tone = "warn";
    text = `Your ${s.plan_name} plan ended on ${dateText(s.expires_at)}. Billing works for ${daysText(s.grace_left)} more.`;
  } else if (s.phase === "trial" && isOwner) {
    tone = s.days_left <= 3 ? "warn" : "info";
    text = `Free trial: ${daysText(s.days_left)} left, with every feature on.`;
  } else if (s.days_left <= 7 && isOwner) {
    tone = "warn";
    text = `Your ${s.plan_name} plan ends in ${daysText(s.days_left)}. Renew now; the days left are kept.`;
  }
  if (!text) return null;
  const Icon = tone === "bad" ? CircleAlert : s.waiting ? Clock : s.phase === "trial" ? Sparkles : CircleAlert;
  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-2.5 border-b px-4 py-2 text-sm md:px-6",
        tone === "bad" && "bg-destructive/10 text-destructive",
        tone === "warn" && "bg-warning/15",
        tone === "info" && "bg-primary/8",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <p className="min-w-0 flex-1">{text}</p>
      {isOwner && pathname !== "/subscription" && (
        <Button asChild size="sm" variant="outline" className="text-foreground shrink-0">
          <Link href="/subscription">{s.waiting ? "View" : s.phase === "trial" ? "See plans" : "Renew"}</Link>
        </Button>
      )}
    </div>
  );
}

/** Shown in place of a screen the plan does not include. */
export function PlanLocked({ label }: { label: string }) {
  const { data: s } = useSubscription();
  const { isOwner } = useAuth();
  return (
    <EmptyState
      icon={isOwner ? Crown : Lock}
      title={`${label} is not in your ${s?.plan_name ?? ""} plan`}
      hint={isOwner ? "Upgrade to switch it on. What you entered earlier is kept." : "Ask the owner to upgrade the subscription."}
      action={
        <Button asChild variant={isOwner ? "default" : "outline"}>
          <Link href={isOwner ? "/subscription" : "/billing"}>{isOwner ? "See plans" : "Go to billing"}</Link>
        </Button>
      }
      className="flex-1"
    />
  );
}
