"use client";

import { Copy, Loader2, MessageCircle, Phone, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QrCode, upiLink } from "@/components/upi-qr";
import { errorText, post } from "@/lib/api";
import { useMediaQuery } from "@/lib/client";
import { money } from "@/lib/money";
import { useSettings } from "@/lib/queries";
import { periodText } from "@/lib/subscription";
import type { Plan, Quote, SubscriptionOrder, SubscriptionOverview } from "@/lib/types";

/** Opens WhatsApp with the payment details already typed. */
export function WhatsAppButton({ order, overview, className }: { order: SubscriptionOrder; overview: SubscriptionOverview; className?: string }) {
  const shop = useSettings().data?.shop_name ?? "";
  const n = overview.contact.whatsapp.replace(/\D/g, "");
  if (!n) return null;
  const text = `Payment done for Kirana POS.\nShop: ${shop}\nPlan: ${order.plan_name}\nAmount: ${money(order.amount)}\nUTR: ${order.utr || "-"}\nOrder: ${order.order_no}\nPlease check and approve.`;
  return (
    <Button asChild variant="outline" className={className}>
      <a href={`https://wa.me/${n.length === 10 ? `91${n}` : n}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
        <MessageCircle /> WhatsApp
      </a>
    </Button>
  );
}

/** Plan -> price and coupon -> UPI QR -> UTR -> sent. With `order` it opens at the UTR step to correct it. */
export function PayDialog({
  plan,
  order: existing,
  overview,
  onClose,
  onPaid,
}: {
  plan: Plan | null;
  order: SubscriptionOrder | null;
  overview: SubscriptionOverview;
  onClose: () => void;
  onPaid: () => void;
}) {
  const open = !!plan || !!existing;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-2xl">
        {plan && <Checkout key={plan.id} plan={plan} overview={overview} onClose={onClose} onPaid={onPaid} />}
        {!plan && existing && <Pay order={existing} overview={overview} onClose={onClose} onPaid={onPaid} />}
      </DialogContent>
    </Dialog>
  );
}

function Checkout({ plan, overview, onClose, onPaid }: { plan: Plan; overview: SubscriptionOverview; onClose: () => void; onPaid: () => void }) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [order, setOrder] = useState<SubscriptionOrder | null>(null);
  const [coupon, setCoupon] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    post<Quote>("subscription/quote", { plan_id: plan.id }).then(
      (q) => live && setQuote(q),
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [plan.id]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (order) return <Pay order={order} overview={overview} onClose={onClose} onPaid={onPaid} />;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{plan.name} plan</DialogTitle>
        <DialogDescription>Check the price, then pay by any UPI app.</DialogDescription>
      </DialogHeader>
      {quote && <Lines q={quote} />}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => setQuote(await post<Quote>("subscription/quote", { plan_id: plan.id, coupon })));
        }}
      >
        <TextField label="Coupon (optional)" value={coupon} onChange={(v) => setCoupon(v.toUpperCase())} maxLength={20} className="flex-1" />
        <Button type="submit" variant="secondary" disabled={busy || !coupon.trim()}>
          Apply
        </Button>
      </form>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!overview.can_pay && (
        <Alert>
          <AlertDescription>
            Your POS provider has not added a UPI ID yet, so payment is not possible.
            {overview.contact.phone && ` Please call ${overview.contact.phone}.`}
          </AlertDescription>
        </Alert>
      )}
      <Button
        size="lg"
        className="h-12 text-base"
        disabled={busy || !quote || (!overview.can_pay && quote.amount > 0)}
        onClick={() => void run(async () => setOrder(await post<SubscriptionOrder>("subscription/checkout", { plan_id: plan.id, coupon: quote?.coupon_code ?? "" })))}
      >
        {busy && <Loader2 className="animate-spin" />} {quote && quote.amount === 0 ? "Continue" : `Pay ${quote ? money(quote.amount) : ""}`}
      </Button>
    </>
  );
}

function Lines({ q }: { q: Quote }) {
  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
  return (
    <dl className="bg-muted/50 flex flex-col gap-1.5 rounded-xl p-4 text-sm">
      {row(`${q.plan_name}, ${periodText(q.period_days).replace(/^(?=[a-z])/, "1 ")}`, money(q.price))}
      {q.credit > 0 && row("Unused days of your current plan", `-${money(q.credit)}`)}
      {q.discount > 0 && row(`Coupon ${q.coupon_code}`, `-${money(q.discount)}`)}
      <div className="mt-1 flex justify-between border-t pt-2 text-base font-semibold">
        <dt>To pay</dt>
        <dd className="tabular">{money(q.amount)}</dd>
      </div>
    </dl>
  );
}

function Pay({ order, overview, onClose, onPaid }: { order: SubscriptionOrder; overview: SubscriptionOverview; onClose: () => void; onPaid: () => void }) {
  const { pay, contact } = overview;
  const fixing = order.status === "submitted";
  const [utr, setUtr] = useState(order.utr);
  const [note, setNote] = useState(order.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<SubscriptionOrder | null>(null);
  const touch = useMediaQuery("(pointer: coarse)");
  const free = order.amount === 0;
  const link = pay.upi_id ? `${upiLink(pay.upi_id, pay.payee || "Kirana POS", order.amount)}&tn=${encodeURIComponent(order.order_no)}` : "";

  if (sent)
    return (
      <>
        <DialogHeader>
          <DialogTitle>Sent for approval</DialogTitle>
          <DialogDescription>
            Your provider has been alerted. {sent.plan_name} switches on by itself as soon as the payment is checked; you can keep working.
          </DialogDescription>
        </DialogHeader>
        {(contact.phone || contact.whatsapp) && <p className="text-sm">In a hurry? Tell them yourself:</p>}
        <div className="flex flex-wrap gap-2 max-sm:[&>*]:flex-1">
          {contact.phone && (
            <Button asChild variant="outline">
              <a href={`tel:${contact.phone}`}>
                <Phone /> Call {contact.phone}
              </a>
            </Button>
          )}
          <WhatsAppButton order={sent} overview={overview} />
          <Button className="sm:ml-auto" onClick={onClose}>
            Done
          </Button>
        </div>
      </>
    );

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-baseline justify-between gap-4 pr-8">
          <span>{fixing ? "Correct the UTR" : free ? "Nothing to pay" : "Scan and pay"}</span>
          <span className="tabular text-2xl font-semibold">{money(order.amount)}</span>
        </DialogTitle>
        <DialogDescription>
          {order.plan_name} plan, order {order.order_no}
        </DialogDescription>
      </DialogHeader>
      <div className={free ? "" : "grid gap-5 md:grid-cols-[230px_1fr]"}>
        {!free && (
          <div className="flex flex-col items-center gap-2 text-center">
            {pay.upi_id ? (
              <QrCode text={link} className="w-full max-w-56 border" label={`UPI QR for ${money(order.amount)}`} />
            ) : (
              // an uploaded picture kept as a data: URL, so next/image has nothing to optimise
              // eslint-disable-next-line @next/next/no-img-element
              <img src={pay.qr_image} alt="Payment QR of your POS provider" className="w-full max-w-56 rounded-lg border bg-white" />
            )}
            {pay.payee && <p className="text-sm font-medium">{pay.payee}</p>}
            {pay.upi_id ? (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs break-all"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(pay.upi_id)
                    .then(() => toast.success("UPI ID copied"))
                    .catch(() => toast.error("Could not copy"))
                }
              >
                {pay.upi_id} <Copy className="size-3.5" />
              </button>
            ) : (
              <p className="text-muted-foreground text-xs">Enter {money(order.amount)} yourself in the UPI app.</p>
            )}
            {touch && link && (
              <Button asChild variant="outline" className="h-11 w-full">
                <a href={link}>
                  <Smartphone /> Open UPI app
                </a>
              </Button>
            )}
          </div>
        )}
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              const o = await post<SubscriptionOrder>(`subscription/orders/${order.id}/paid`, { utr, note });
              onPaid();
              setSent(o);
            } catch (err) {
              setError(errorText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {!free && (
            <>
              <ol className="text-muted-foreground list-decimal space-y-1 pl-4 text-sm">
                <li>Scan the QR with any UPI app and pay exactly {money(order.amount)}.</li>
                <li>Copy the 12-digit UTR (reference number) from the payment details.</li>
                <li>Enter it here. Your provider checks it and switches the plan on.</li>
              </ol>
              <TextField label="UTR / UPI reference number" value={utr} onChange={(v) => setUtr(v.replace(/[^\d ]/g, ""))} inputMode="numeric" placeholder="12 digits" maxLength={16} required className="[&_input]:h-11 [&_input]:text-base" />
            </>
          )}
          <TextField label="Note for your provider (optional)" value={note} onChange={setNote} maxLength={200} />
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" size="lg" className="h-12 text-base" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} {fixing ? "Save" : free ? "Ask for approval" : "I have paid"}
          </Button>
        </form>
      </div>
    </>
  );
}
