"use client";

import { Banknote, CreditCard, HandCoins, Loader2, QrCode, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { UpiQr } from "@/components/upi-qr";
import { errorText } from "@/lib/api";
import { money, rupeesText, toPaise } from "@/lib/money";
import { useFeature } from "@/lib/subscription";
import type { Customer, Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface Payment {
  cash: number;
  upi: number;
  card: number;
  credit: number;
  pay_ref: string;
}

const MODES = [
  { key: "cash", label: "Cash", icon: Banknote },
  { key: "upi", label: "UPI", icon: QrCode },
  { key: "card", label: "Card", icon: CreditCard },
  { key: "credit", label: "Credit", icon: HandCoins },
] as const;
type Mode = (typeof MODES)[number]["key"];

export function PaymentDialog({
  open,
  onOpenChange,
  total,
  customer,
  settings,
  onPay,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  total: number;
  customer: Customer | null;
  settings: Settings;
  onPay: (p: Payment) => Promise<void>;
}) {
  const credit = useFeature("credit");
  const qrOn = useFeature("display");
  const upiId = qrOn ? settings.upi_id : "";
  const [v, setV] = useState<Record<Mode, string>>({ cash: "", upi: "", card: "", credit: "" });
  const [tender, setTender] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tenderRef = useRef<HTMLInputElement>(null);
  const refRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);

  // each time the dialog opens: all cash, nothing tendered yet
  const [openedFor, setOpenedFor] = useState<number | null>(null);
  const now = open ? total : null;
  if (openedFor !== now) {
    setOpenedFor(now);
    if (now !== null) {
      setV({ cash: rupeesText(now) || "0", upi: "", card: "", credit: "" });
      setTender("");
      setRef("");
      setError("");
    }
  }
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => tenderRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [open]);

  const paise = useMemo(() => {
    const out: Record<Mode, number | null> = { cash: toPaise(v.cash), upi: toPaise(v.upi), card: toPaise(v.card), credit: toPaise(v.credit) };
    return out;
  }, [v]);
  const bad = Object.values(paise).some((x) => x === null || x < 0);
  const paid = bad ? 0 : (paise.cash ?? 0) + (paise.upi ?? 0) + (paise.card ?? 0) + (paise.credit ?? 0);
  const left = total - paid;
  const tendered = toPaise(tender);
  const change = tendered !== null && tender ? tendered - (paise.cash ?? 0) : null;
  const creditTooHigh = customer && customer.credit_limit > 0 && (paise.credit ?? 0) + customer.balance > customer.credit_limit;

  // after "All X" the next Enter creates the bill: cash goes to the change box, UPI/card to the
  // reference box (both inside the form), credit straight to the button
  const only = (k: Mode) => {
    setV({ cash: "", upi: "", card: "", credit: "", [k]: rupeesText(total) || "0" } as Record<Mode, string>);
    const target = k === "cash" ? tenderRef : k === "credit" ? submitRef : refRef;
    setTimeout(() => target.current?.focus(), 0);
  };

  const submit = async () => {
    if (bad) return setError("Enter amounts as numbers, e.g. 250 or 99.50");
    if (left !== 0) return setError(left > 0 ? `Still ${money(left)} to collect` : `${money(-left)} more than the bill`);
    if ((paise.credit ?? 0) > 0 && !customer) return setError("Select a customer on the bill to sell on credit");
    setBusy(true);
    setError("");
    try {
      await onPay({ cash: paise.cash ?? 0, upi: paise.upi ?? 0, card: paise.card ?? 0, credit: paise.credit ?? 0, pay_ref: ref });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-baseline justify-between gap-4 pr-8">
            <span>Payment</span>
            <span className="tabular text-3xl font-semibold tracking-tight">{money(total)}</span>
          </DialogTitle>
          <DialogDescription>Split across modes if the customer pays part by cash and part by UPI.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-5 md:grid-cols-[1fr_200px]"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-3">
            {MODES.map(({ key, label, icon: Icon }) => {
              const noCredit = key === "credit" && !credit;
              const disabled = noCredit || (key === "credit" && !customer);
              return (
                <div key={key} className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-32 justify-start gap-2"
                    disabled={disabled}
                    onClick={() => only(key)}
                    title={`Whole bill by ${label}`}
                  >
                    <Icon className="text-muted-foreground" /> All {label}
                  </Button>
                  <div className="relative flex-1">
                    <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm">₹</span>
                    <Input
                      aria-label={`${label} amount`}
                      inputMode="decimal"
                      className="tabular h-11 pl-7 text-right text-base"
                      value={v[key]}
                      disabled={disabled}
                      placeholder={noCredit ? "Not in your plan" : disabled ? "Select a customer first" : "0"}
                      onChange={(e) => setV((x) => ({ ...x, [key]: e.target.value }))}
                      onFocus={(e) => e.target.select()}
                    />
                  </div>
                </div>
              );
            })}
            {customer && (
              <p className="text-muted-foreground text-xs">
                {customer.name} owes {money(Math.max(0, customer.balance))}
                {customer.credit_limit > 0 && ` · limit ${money(customer.credit_limit)}`}
              </p>
            )}
            {creditTooHigh && (
              <p className="text-warning flex items-center gap-1.5 text-xs">
                <TriangleAlert className="size-3.5" /> This credit goes over the customer’s limit; the server will refuse it.
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 border-t pt-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="tender">Cash received</Label>
                <Input
                  id="tender"
                  ref={tenderRef}
                  inputMode="decimal"
                  className="tabular h-11 text-right text-base"
                  placeholder="for change"
                  value={tender}
                  onChange={(e) => setTender(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ref">UPI / card reference</Label>
                <Input id="ref" ref={refRef} className="h-11" placeholder="optional" value={ref} maxLength={40} onChange={(e) => setRef(e.target.value)} />
              </div>
            </div>
            <div
              className={cn(
                "rounded-xl px-4 py-3 text-center text-lg font-semibold",
                left !== 0 || bad ? "bg-warning/15 text-foreground" : "bg-success/12 text-success",
              )}
              aria-live="polite"
            >
              {bad
                ? "Check the amounts"
                : left > 0
                  ? `Remaining ${money(left)}`
                  : left < 0
                    ? `Excess ${money(-left)}`
                    : change !== null && change >= 0
                      ? `Return change ${money(change)}`
                      : change !== null
                        ? `Short by ${money(-change)}`
                        : "Fully paid ✓"}
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Button ref={submitRef} type="submit" size="lg" className="h-12 text-base" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              Create bill <Kbd className="bg-primary-foreground/15 text-primary-foreground ml-1">Enter</Kbd>
            </Button>
          </div>
          <div
            className={cn(
              "bg-muted/50 flex flex-col items-center justify-center gap-2 rounded-xl p-3 text-center",
              !(upiId && (paise.upi ?? 0) > 0) && "max-md:hidden",
            )}
          >
            {upiId && (paise.upi ?? 0) > 0 ? (
              <>
                <UpiQr upiId={upiId} shop={settings.shop_name} amount={paise.upi ?? 0} className="w-full max-w-44" />
                <p className="text-xs font-medium">Scan to pay {money(paise.upi ?? 0)}</p>
                <p className="text-muted-foreground text-[11px]">Check the money arrived in your UPI app before creating the bill.</p>
              </>
            ) : (
              <>
                <QrCode className="text-muted-foreground size-8" />
                <p className="text-muted-foreground text-xs">
                  {upiId ? "Enter a UPI amount to show the payment QR." : qrOn ? "Add your UPI ID in Settings to show a payment QR." : "The payment QR is not in your plan."}
                </p>
              </>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
