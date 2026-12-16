"use client";

import { CircleCheck, ShoppingBasket } from "lucide-react";
import { useSyncExternalStore } from "react";
import { UpiQr } from "@/components/upi-qr";
import type { DisplayState } from "@/lib/cart";
import { money, qtyText } from "@/lib/money";

// The billing tab writes pos_display to localStorage and posts on a BroadcastChannel.
let cached: { raw: string | null; value: DisplayState | null } = { raw: null, value: null };
function snapshot(): DisplayState | null {
  const raw = localStorage.getItem("pos_display");
  if (raw !== cached.raw) {
    let value: DisplayState | null = null;
    try {
      value = JSON.parse(raw ?? "null") as DisplayState | null;
    } catch {
      /* ignore */
    }
    cached = { raw, value };
  }
  return cached.value;
}
function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => e.key === "pos_display" && cb();
  window.addEventListener("storage", onStorage);
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel("pos_display");
    ch.onmessage = cb;
  } catch {
    /* older browser: the storage event still works */
  }
  return () => {
    window.removeEventListener("storage", onStorage);
    ch?.close();
  };
}

/** Second screen facing the customer. Open it on the billing computer; it follows the cart. */
export default function CustomerDisplay() {
  const d = useSyncExternalStore(subscribe, snapshot, () => null);
  const lines = d?.lines ?? [];
  const items = lines.length;
  return (
    <div className="bg-background flex min-h-dvh flex-col">
      <header className="bg-sidebar text-sidebar-foreground flex items-center justify-between px-8 py-5">
        <div className="flex items-center gap-3">
          <div className="bg-sidebar-primary text-sidebar-primary-foreground grid size-10 place-items-center rounded-xl">
            <ShoppingBasket className="size-5" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{d?.shop || "Welcome"}</h1>
        </div>
        {items > 0 && (
          <span className="text-sidebar-foreground/70 text-lg">
            {items} item{items === 1 ? "" : "s"}
          </span>
        )}
      </header>

      {d?.paid && !items ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <CircleCheck className="text-success size-24" strokeWidth={1.5} />
          <p className="text-4xl font-semibold">Thank you!</p>
          <p className="text-muted-foreground text-2xl">
            Bill {d.paid.invoice} · <span className="tabular text-foreground font-medium">{money(d.paid.total)}</span> paid
          </p>
          <p className="text-muted-foreground mt-6 text-lg">Please visit again.</p>
        </main>
      ) : !items ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <ShoppingBasket className="text-muted-foreground/40 size-20" strokeWidth={1.25} />
          <p className="text-3xl font-semibold">Welcome!</p>
          <p className="text-muted-foreground text-xl">Your items will appear here.</p>
        </main>
      ) : (
        <main className="grid flex-1 content-start gap-6 p-6 lg:grid-cols-[1fr_380px] lg:p-8">
          <div className="bg-card overflow-hidden rounded-2xl border">
            <table className="w-full text-xl">
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-6 py-4 font-medium">{l.name}</td>
                    <td className="text-muted-foreground tabular px-4 py-4 text-right text-lg whitespace-nowrap">
                      {qtyText(l.qty)} {l.unit} × {money(l.price)}
                    </td>
                    <td className="tabular px-6 py-4 text-right font-semibold whitespace-nowrap">{money(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <aside className="flex flex-col gap-5">
            <div className="bg-primary text-primary-foreground rounded-2xl p-6">
              <p className="text-primary-foreground/80 text-lg">Total to pay</p>
              <p className="tabular mt-1 text-6xl font-bold tracking-tight">{money(d?.total ?? 0)}</p>
              {(d?.discount ?? 0) > 0 && <p className="text-primary-foreground/90 mt-3 text-lg">Discount {money(d?.discount ?? 0)}</p>}
              {(d?.saved ?? 0) > 0 && <p className="mt-1 text-lg font-medium">You save {money(d?.saved ?? 0)} on MRP</p>}
            </div>
            {d?.upi && d.total > 0 && (
              <div className="bg-card flex flex-col items-center gap-3 rounded-2xl border p-6">
                <UpiQr upiId={d.upi} shop={d.shop} amount={d.total} className="w-full max-w-64" />
                <p className="text-muted-foreground text-lg">Scan to pay by UPI</p>
              </div>
            )}
          </aside>
        </main>
      )}
    </div>
  );
}
