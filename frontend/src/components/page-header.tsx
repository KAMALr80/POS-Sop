import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    // On phones the title bar already names the screen: the heading stays for screen readers and the
    // actions become one row of buttons that scrolls sideways.
    <div className={cn("flex flex-wrap items-end justify-between gap-3", !actions && "max-md:sr-only", className)}>
      <div className="min-w-0 max-md:sr-only">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground mt-1 text-sm">{description}</p>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none]">
          {actions}
        </div>
      )}
    </div>
  );
}
