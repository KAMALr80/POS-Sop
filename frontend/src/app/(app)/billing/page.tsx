"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, Minus, PauseCircle, PlayCircle, Plus, ShoppingBasket, Trash2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { PaymentDialog, type Payment } from "@/components/billing/payment-dialog";
import { ReceiptDialog } from "@/components/billing/receipt-dialog";
import { CustomerForm } from "@/components/customer-form";
import { CustomerPicker } from "@/components/customer-picker";
import { ItemSearch, type ItemSearchHandle } from "@/components/item-search";
import { EmptyState, ErrorState } from "@/components/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { errorText, get, newRequestId, post } from "@/lib/api";
import { addItem, bestPrice, cartStore, newCart, publishDisplay, totals, updateLine } from "@/lib/cart";
import { counterName } from "@/lib/counter";
import { LOOSE_UNITS, lineAmount, money, qtyText, rupeesText, toMilli, toPaise, when } from "@/lib/money";
import { loyaltyOn, pointValuePaise, useCustomers, useHeld, useItems, useSettings } from "@/lib/queries";
import { useFeature } from "@/lib/subscription";
import type { Cart, CartLine, Item, Sale } from "@/lib/types";
import { cn } from "@/lib/utils";

function LineRow({
  line,
  index,
  item,
  focusQty,
  onChange,
  onRemove,
  onDone,
}: {
  line: CartLine;
  index: number;
  item?: Item;
  focusQty: boolean;
  onChange: (patch: Partial<CartLine>) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const [qty, setQty] = useState(qtyText(line.qty));
  const [rate, setRate] = useState(rupeesText(line.price));
  const qtyRef = useRef<HTMLInputElement>(null);
  // follow changes made elsewhere (another scan, an offer kicking in) without overwriting "1." while typing
  const [seen, setSeen] = useState({ qty: line.qty, price: line.price });
  if (seen.qty !== line.qty || seen.price !== line.price) {
    setSeen({ qty: line.qty, price: line.price });
    if (toMilli(qty) !== line.qty) setQty(qtyText(line.qty));
    if (toPaise(rate) !== line.price) setRate(rupeesText(line.price));
  }
  useEffect(() => {
    if (focusQty) {
      qtyRef.current?.focus();
      qtyRef.current?.select();
    }
  }, [focusQty]);

  const loose = LOOSE_UNITS.includes(line.unit);
  const best = item ? bestPrice(item, line.qty) : line.price;
  const short = item && item.stock < line.qty;
  const enter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onDone();
    }
  };
  return (
    <div className="group grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-b px-3 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_132px_104px_96px_36px] sm:px-4">
      <div className="min-w-0">
        <p className="truncate font-medium">
          <span className="text-muted-foreground tabular mr-1.5 text-xs">{index + 1}.</span>
          {line.name}
        </p>
        <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {line.mrp > 0 && <span>MRP {money(line.mrp)}</span>}
          <span>per {line.unit}</span>
          {item && item.bulk_qty > 0 && item.bulk_price > 0 && (
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
              {qtyText(item.bulk_qty)}+ at {money(item.bulk_price)}
            </Badge>
          )}
          {!line.manual && best < (item?.price ?? best) && (
            <Badge className="bg-success/15 text-success h-4 px-1.5 text-[10px]">Offer</Badge>
          )}
          {line.manual && line.price < best && <Badge className="bg-warning/20 text-foreground h-4 px-1.5 text-[10px]">Below price</Badge>}
          {short && <span className="text-destructive">Only {qtyText(item.stock)} in stock</span>}
        </div>
      </div>
      <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive sm:hidden" onClick={onRemove} aria-label={`Remove ${line.name}`}>
        <X />
      </Button>
      <div className="col-span-2 flex items-center gap-2 sm:contents">
        <div className="flex items-center gap-1">
          {!loose && (
            <Button variant="outline" size="icon" className="size-9" aria-label="One less" onClick={() => onChange({ qty: Math.max(1000, line.qty - 1000) })}>
              <Minus />
            </Button>
          )}
          <Input
            ref={qtyRef}
            aria-label={`Quantity of ${line.name}`}
            inputMode="decimal"
            className={cn("tabular h-9 text-center", loose ? "w-24 sm:w-full" : "w-12 px-1")}
            value={qty}
            onChange={(e) => {
              setQty(e.target.value);
              const m = toMilli(e.target.value);
              if (m !== null && m > 0) onChange({ qty: m });
            }}
            onBlur={() => setQty(qtyText(line.qty))}
            onFocus={(e) => e.target.select()}
            onKeyDown={enter}
          />
          {!loose && (
            <Button variant="outline" size="icon" className="size-9" aria-label="One more" onClick={() => onChange({ qty: line.qty + 1000 })}>
              <Plus />
            </Button>
          )}
        </div>
        <div className="relative min-w-0 flex-1 sm:flex-none">
          <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs">₹</span>
          <Input
            aria-label={`Rate of ${line.name}`}
            inputMode="decimal"
            className="tabular h-9 pl-6 text-right"
            value={rate}
            onChange={(e) => {
              setRate(e.target.value);
              const p = toPaise(e.target.value);
              if (p !== null && p >= 0) onChange({ price: p });
            }}
            onBlur={() => setRate(rupeesText(line.price))}
            onFocus={(e) => e.target.select()}
            onKeyDown={enter}
          />
        </div>
        <p className="tabular ml-auto min-w-[4.5rem] text-right font-semibold sm:ml-0 sm:min-w-0">{money(lineAmount(line.qty, line.price))}</p>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive hidden sm:inline-flex"
          onClick={onRemove}
          aria-label={`Remove ${line.name}`}
        >
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}

function SummaryRow({ label, value, muted, className }: { label: string; value: string; muted?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between text-sm", muted && "text-muted-foreground", className)}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

export default function BillingPage() {
  const qc = useQueryClient();
  const items = useItems();
  const settings = useSettings();
  const customers = useCustomers();
  const held = useHeld();
  const cart = useSyncExternalStore(cartStore.subscribe, cartStore.get, () => null);
  const setCart = cartStore.set;
  const [focusLine, setFocusLine] = useState(-1);
  const [payOpen, setPayOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [custOpen, setCustOpen] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [discountText, setDiscountText] = useState("");
  // a different bill (loaded, resumed, paid, cleared) shows its own discount in the box
  const [discountFor, setDiscountFor] = useState("");
  if (cart && discountFor !== cart.rid) {
    setDiscountFor(cart.rid);
    setDiscountText(rupeesText(cart.discount));
  }
  const search = useRef<ItemSearchHandle>(null);

  const itemsById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const customer = customers.data?.find((c) => c.id === cart?.customer_id) ?? null;
  const pointValue = pointValuePaise(settings.data);
  const loyalty = useQuery({
    queryKey: ["loyalty", cart?.customer_id],
    queryFn: () => get<{ points: number; point_value: number }>(`customers/${cart?.customer_id}/loyalty`),
    enabled: !!cart?.customer_id && loyaltyOn(settings.data),
  });
  const t = useMemo(() => (cart ? totals(cart, pointValue) : null), [cart, pointValue]);

  const screenOn = useFeature("display");
  // customer screen follows the cart; after payment it shows "paid" until the next item is scanned
  const lastPaid = useRef<{ invoice: string; total: number } | undefined>(undefined);
  useEffect(() => {
    if (!screenOn || !cart || !t || !settings.data) return;
    if (cart.lines.length) lastPaid.current = undefined;
    publishDisplay({
      shop: settings.data.shop_name,
      upi: settings.data.upi_id,
      total: t.total,
      discount: t.discount,
      saved: t.saved,
      lines: cart.lines.map((l) => ({ name: l.name, qty: l.qty, unit: l.unit, price: l.price, amount: lineAmount(l.qty, l.price) })),
      paid: lastPaid.current,
    });
  }, [screenOn, cart, t, settings.data]);

  const anyDialog = payOpen || clearOpen || custOpen || !!receipt;
  const add = (it: Item) => {
    if (!cart) return;
    const r = addItem(cart, it);
    setCart(r.cart);
    if (r.loose) setFocusLine(r.index);
    else {
      setFocusLine(-1);
      search.current?.focus();
    }
  };

  const hold = useMutation({
    mutationFn: async () => {
      if (!cart?.lines.length || !t) return;
      const label = `${customer ? customer.name : counterName()} · ${money(t.total)}`;
      await post("held", { label, data: cart });
    },
    onSuccess: () => {
      toast.success("Bill put on hold");
      const c = newCart();
      setCart(c);
      void qc.invalidateQueries({ queryKey: ["held"] });
      search.current?.focus();
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const resume = useMutation({
    mutationFn: async (id: number) => {
      if (cart?.lines.length) throw new Error("Finish or hold the current bill first");
      return post<{ data: Partial<Cart> }>(`held/${id}/take`);
    },
    onSuccess: (r) => {
      const d = r.data;
      const c: Cart = {
        lines: d.lines ?? [],
        discount: d.discount ?? 0,
        customer_id: d.customer_id ?? null,
        redeem: d.redeem ?? 0,
        rid: d.rid || newRequestId(),
      };
      setCart(c);
      void qc.invalidateQueries({ queryKey: ["held"] });
    },
    onError: (e) => {
      toast.error(errorText(e));
      void qc.invalidateQueries({ queryKey: ["held"] });
    },
  });

  const pay = async (p: Payment) => {
    if (!cart) return;
    const sale = await post<Sale>("sales", {
      request_id: cart.rid,
      counter: counterName(),
      customer_id: cart.customer_id,
      discount: cart.discount,
      redeem_points: cart.redeem,
      lines: cart.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, price: l.price })),
      ...p,
    });
    lastPaid.current = { invoice: sale.invoice_no, total: sale.total };
    setPayOpen(false);
    setCart(newCart());
    setReceipt(sale);
    void qc.invalidateQueries({ queryKey: ["items"] });
    void qc.invalidateQueries({ queryKey: ["customers"] });
    void qc.invalidateQueries({ queryKey: ["loyalty"] });
  };

  const openPay = useCallback(() => {
    if (!cart?.lines.length) return toast.error("Add an item first");
    if (cart.lines.some((l) => l.qty <= 0)) return toast.error("Every line needs a quantity");
    if (t && t.discount > t.subtotal) return toast.error("Discount is more than the bill");
    setPayOpen(true);
  }, [cart, t]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (anyDialog) return;
      if (e.key === "F2") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === "F9") {
        e.preventDefault();
        openPay();
      } else if (e.key === "F4") {
        e.preventDefault();
        if (cart?.lines.length) hold.mutate();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [anyDialog, openPay, cart, hold]);

  if (items.isError || settings.isError) {
    return <ErrorState className="m-auto" error={items.error ?? settings.error} retry={() => { void items.refetch(); void settings.refetch(); }} />;
  }

  const loading = !cart || items.isPending || settings.isPending;
  const points = loyalty.data?.points ?? 0;

  return (
    <div className="grid flex-1 content-start gap-4 p-3 max-md:pb-24 md:p-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:content-stretch lg:gap-5 lg:p-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* left: scan + cart */}
      <section className="flex min-h-0 min-w-0 flex-col gap-3" aria-label="Bill">
        {loading ? (
          <Skeleton className="h-12 w-full rounded-xl" />
        ) : (
          <ItemSearch ref={search} items={items.data} onPick={add} autoFocus />
        )}
        <div className="bg-card flex min-h-[240px] flex-1 flex-col overflow-hidden rounded-xl border shadow-xs max-md:min-h-0 max-md:rounded-2xl md:max-lg:max-h-[46vh] lg:min-h-[320px]">
          <div className="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_132px_104px_96px_36px] gap-3 border-b px-4 py-2 text-xs font-medium tracking-wide uppercase sm:grid">
            <span>Item</span>
            <span className="text-center">Qty</span>
            <span className="text-right">Rate</span>
            <span className="text-right">Amount</span>
            <span />
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : cart.lines.length === 0 ? (
              <EmptyState
                icon={ShoppingBasket}
                title="The bill is empty"
                hint={
                  <>
                    <span className="md:hidden">Type an item name or scan its barcode in the box above.</span>
                    <span className="max-md:hidden">
                      Scan a barcode or type an item name. <Kbd>F2</Kbd> search · <Kbd>F9</Kbd> payment · <Kbd>F4</Kbd> hold
                    </span>
                  </>
                }
              />
            ) : (
              cart.lines.map((l, i) => (
                <LineRow
                  key={`${l.item_id}-${i}`}
                  line={l}
                  index={i}
                  item={itemsById.get(l.item_id)}
                  focusQty={focusLine === i}
                  onChange={(patch) => setCart(updateLine(cart, i, patch, itemsById.get(l.item_id)))}
                  onRemove={() => {
                    setCart({ ...cart, lines: cart.lines.filter((_, j) => j !== i) });
                    search.current?.focus();
                  }}
                  onDone={() => {
                    setFocusLine(-1);
                    search.current?.focus();
                  }}
                />
              ))
            )}
          </div>
        </div>
        {(held.data?.length ?? 0) > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-sm">On hold:</span>
            {held.data?.map((h) => (
              <Button key={h.id} variant="secondary" size="sm" onClick={() => resume.mutate(h.id)} disabled={resume.isPending} title={`Held ${when(h.ts)}`}>
                <PlayCircle /> {h.label}
              </Button>
            ))}
          </div>
        )}
      </section>

      {/* right: totals, customer, actions */}
      <aside className="flex flex-col gap-3" aria-label="Payment summary">
        <div className="bg-card flex flex-col gap-4 rounded-xl border p-4 shadow-xs max-md:rounded-2xl lg:sticky lg:top-[4.5rem]">
          <div className="max-md:hidden">
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Total</p>
            {loading || !t ? (
              <Skeleton className="mt-1 h-11 w-40" />
            ) : (
              <p className="tabular text-[2.6rem] leading-tight font-semibold tracking-tight" aria-live="polite">
                {money(t.total)}
              </p>
            )}
          </div>
          {t && (
            <div className="space-y-1.5 border-y py-3 max-md:border-t-0 max-md:pt-0">
              <SummaryRow label={`Subtotal · ${t.items} item${t.items === 1 ? "" : "s"}`} value={money(t.subtotal)} muted />
              {t.discount > 0 && <SummaryRow label="Discount" value={`-${money(t.discount)}`} muted />}
              {t.roundoff !== 0 && <SummaryRow label="Round off" value={money(t.roundoff)} muted />}
              {t.saved > 0 && <SummaryRow label="Customer saves on MRP" value={money(t.saved)} className="text-success" />}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label>Customer</Label>
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setCustOpen(true)}>
                <UserPlus className="size-3.5" /> New
              </Button>
            </div>
            {customers.isPending || !cart ? (
              <Skeleton className="h-10 w-full" />
            ) : (
              <CustomerPicker
                customers={customers.data ?? []}
                value={cart.customer_id}
                onChange={(id) => setCart({ ...cart, customer_id: id, redeem: 0 })}
              />
            )}
            {customer && (
              <p className={cn("text-xs", customer.balance > 0 ? "text-destructive" : "text-muted-foreground")}>
                {customer.balance > 0
                  ? `Owes ${money(customer.balance)}`
                  : customer.balance < 0
                    ? `Advance with shop ${money(-customer.balance)}`
                    : "No dues"}
                {loyaltyOn(settings.data) && loyalty.data && ` · ${points} points`}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount">Discount ₹</Label>
              <Input
                id="discount"
                inputMode="decimal"
                className="tabular h-10 text-right"
                placeholder="0"
                value={discountText}
                disabled={!cart}
                onChange={(e) => {
                  setDiscountText(e.target.value);
                  const p = toPaise(e.target.value);
                  if (cart && p !== null && p >= 0) setCart({ ...cart, discount: p });
                }}
              />
            </div>
            {customer && loyaltyOn(settings.data) && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="redeem">Redeem points</Label>
                <Input
                  id="redeem"
                  inputMode="numeric"
                  className="tabular h-10 text-right"
                  placeholder={`max ${points}`}
                  value={cart?.redeem || ""}
                  onChange={(e) => {
                    const n = Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 0));
                    if (cart) setCart({ ...cart, redeem: Math.min(n, points) });
                  }}
                />
              </div>
            )}
          </div>

          <Button size="lg" className="h-14 text-lg max-md:hidden" onClick={openPay} disabled={loading}>
            Payment <Kbd className="bg-primary-foreground/15 text-primary-foreground ml-1">F9</Kbd>
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-10" onClick={() => hold.mutate()} disabled={!cart?.lines.length || hold.isPending}>
              {hold.isPending ? <Loader2 className="animate-spin" /> : <PauseCircle />} Hold <Kbd>F4</Kbd>
            </Button>
            <Button variant="outline" className="hover:text-destructive h-10" onClick={() => setClearOpen(true)} disabled={!cart?.lines.length}>
              <Trash2 /> Clear
            </Button>
          </div>
          {(held.data?.length ?? 0) > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className="text-muted-foreground">
                  {held.data?.length} bill{held.data?.length === 1 ? "" : "s"} on hold
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-2">
                {held.data?.map((h) => (
                  <button
                    key={h.id}
                    className="hover:bg-accent flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm"
                    onClick={() => resume.mutate(h.id)}
                  >
                    <span className="truncate">{h.label}</span>
                    <span className="text-muted-foreground text-xs">{when(h.ts)}</span>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          )}
        </div>
      </aside>

      {cart && t && cart.lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 px-3 pb-2 md:hidden">
          <button
            type="button"
            onClick={openPay}
            disabled={loading}
            aria-label={`Payment, total ${money(t.total)}`}
            className="bg-primary text-primary-foreground shadow-primary/30 flex h-[3.75rem] w-full items-center gap-3 rounded-2xl px-3 shadow-lg transition active:scale-[0.99] disabled:opacity-60"
          >
            <span className="tabular grid size-9 shrink-0 place-items-center rounded-xl bg-white/15 text-sm font-semibold">{t.items}</span>
            <span className="flex min-w-0 flex-col items-start leading-tight">
              <span className="text-[11px] font-medium opacity-80">{t.discount > 0 ? `Total after ${money(t.discount)} off` : "Total"}</span>
              <span className="tabular truncate text-xl font-semibold tracking-tight">{money(t.total)}</span>
            </span>
            <span className="ml-auto flex items-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-base font-semibold">
              Pay <ChevronRight className="size-5" />
            </span>
          </button>
        </div>
      )}

      {settings.data && t && (
        <PaymentDialog open={payOpen} onOpenChange={setPayOpen} total={t.total} customer={customer} settings={settings.data} onPay={pay} />
      )}
      <ReceiptDialog
        sale={receipt}
        fresh
        onClose={() => {
          setReceipt(null);
          setTimeout(() => search.current?.focus(), 50);
        }}
      />
      <CustomerForm
        open={custOpen}
        onOpenChange={setCustOpen}
        onSaved={(id) => {
          if (cart) setCart({ ...cart, customer_id: id, redeem: 0 });
        }}
      />
      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear the whole bill?</AlertDialogTitle>
            <AlertDialogDescription>All {cart?.lines.length} lines on this bill will be removed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90 text-white"
              onClick={() => {
                setCart(newCart());
                setTimeout(() => search.current?.focus(), 50);
              }}
            >
              Clear bill
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
