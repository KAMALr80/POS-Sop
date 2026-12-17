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
    <Card className={cn("gap-1 py-4 max-md:rounded-2xl max-md:py-3", className)}>
      <CardContent className="flex items-end justify-between gap-2 px-4 max-md:flex-col max-md:items-start max-md:px-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs font-medium max-md:line-clamp-2 max-md:text-[11px] max-md:leading-tight">{label}</p>
          {value === null ? (
            <div className="bg-muted mt-1.5 h-7 w-20 animate-pulse rounded" />
          ) : (
            <p
              className={cn(
                "mt-0.5 truncate text-2xl font-semibold tracking-tight max-md:text-lg",
                tone === "bad" && "text-destructive",
                tone === "good" && "text-success",
              )}
            >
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
