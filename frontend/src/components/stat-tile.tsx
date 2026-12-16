import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** A labelled number. `value` null shows a loading bar. */
export function StatTile({
  label,
  value,
  sub,
  tone,
  action,
  className,
}: {
  label: string;
  value: string | null;
  sub?: React.ReactNode;
  tone?: "bad" | "good";
  action?: { label: string; onClick: () => void };
  className?: string;
}) {
  return (
    <Card className={cn("gap-1 py-4", className)}>
      <CardContent className="flex items-end justify-between gap-2 px-4">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs font-medium">{label}</p>
          {value === null ? (
            <div className="bg-muted mt-1.5 h-7 w-20 animate-pulse rounded" />
          ) : (
            <p className={cn("tabular mt-0.5 truncate text-2xl font-semibold tracking-tight", tone === "bad" && "text-destructive", tone === "good" && "text-success")}>
              {value}
            </p>
          )}
          {sub && <p className="text-muted-foreground mt-0.5 text-xs">{sub}</p>}
        </div>
        {action && (
          <Button variant="link" size="sm" className="h-auto shrink-0 p-0" onClick={action.onClick}>
            {action.label}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
