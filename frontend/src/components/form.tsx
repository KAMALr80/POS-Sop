"use client";

import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Label + control + hint, with the control wired to the label. */
export function FormField({
  label,
  hint,
  className,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className="text-[13px]">
        {label}
      </Label>
      {children(id)}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

/** Text input bound to a string. */
export function TextField({
  label,
  value,
  onChange,
  hint,
  className,
  ...props
}: {
  label: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  className?: string;
} & Omit<React.ComponentProps<typeof Input>, "value" | "onChange">) {
  return (
    <FormField label={label} hint={hint} className={className}>
      {(id) => <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" {...props} />}
    </FormField>
  );
}

/** Rupee amount typed as text; parsed with toPaise() by the caller. */
export function MoneyField(props: React.ComponentProps<typeof TextField>) {
  return <TextField inputMode="decimal" placeholder="0.00" {...props} />;
}
