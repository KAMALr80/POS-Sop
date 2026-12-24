import { Badge } from "@/components/ui/badge";
import type { OrderStatus, Phase } from "@/lib/types";
import { cn } from "@/lib/utils";

const ORDER: Record<OrderStatus, [string, string]> = {
  created: ["Not paid yet", ""],
  submitted: ["Waiting for approval", "bg-warning/20 text-foreground"],
  approved: ["Approved", "bg-success/15 text-success"],
  rejected: ["Not approved", "bg-destructive/10 text-destructive"],
  cancelled: ["Cancelled", ""],
};

export function OrderBadge({ status }: { status: OrderStatus }) {
  const [label, tone] = ORDER[status];
  return (
    <Badge variant="secondary" className={tone}>
      {label}
    </Badge>
  );
}

const PHASE: Record<Phase, [string, string]> = {
  trial: ["Free trial", "bg-primary/12 text-primary"],
  active: ["Active", "bg-success/15 text-success"],
  grace: ["Ended, grace days", "bg-warning/20 text-foreground"],
  locked: ["View-only", "bg-destructive/10 text-destructive"],
};

export function PhaseBadge({ phase, suspended, className }: { phase: Phase; suspended?: boolean; className?: string }) {
  const [label, tone] = PHASE[phase];
  return (
    <Badge variant="secondary" className={cn(tone, className)}>
      {suspended ? "On hold" : label}
    </Badge>
  );
}
