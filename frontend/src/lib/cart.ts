"use client";

import { newRequestId } from "./api";
import { lineAmount, today } from "./money";
import type { Cart, CartLine, Item } from "./types";

const KEY = "pos_cart";

export function newCart(): Cart {
  return { lines: [], discount: 0, customer_id: null, redeem: 0, rid: newRequestId() };
}

export function loadCart(): Cart {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Cart> | null;
    if (c && Array.isArray(c.lines)) {
      return {
        lines: c.lines.filter((l) => Number.isInteger(l.item_id) && Number.isInteger(l.qty) && Number.isInteger(l.price)),
        discount: Number.isInteger(c.discount) ? (c.discount as number) : 0,
        customer_id: c.customer_id ?? null,
        redeem: Number.isInteger(c.redeem) ? (c.redeem as number) : 0,
        rid: typeof c.rid === "string" && c.rid ? c.rid : newRequestId(),
      };
    }
  } catch {
    /* fall through */
  }
  return newCart();
}

export function saveCart(c: Cart) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* ignore */
  }
}

/** The counter's cart for useSyncExternalStore. Kept in localStorage so a refresh or crash loses nothing. */
let current: Cart | null = null;
const listeners = new Set<() => void>();
export const cartStore = {
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  get(): Cart {
    return (current ??= loadCart());
  },
  set(c: Cart) {
    current = c;
    saveCart(c);
    listeners.forEach((f) => f());
  },
};

/** Lowest price the item qualifies for at this quantity. Same rules as Pos::bestPrice() on the server. */
export function bestPrice(it: Pick<Item, "price" | "offer_price" | "offer_from" | "offer_to" | "bulk_qty" | "bulk_price">, qty: number): number {
  const d = today();
  let p = it.price;
  if (it.offer_price && (it.offer_from || d) <= d && d <= (it.offer_to || d)) p = Math.min(p, it.offer_price);
  if (it.bulk_qty && it.bulk_price && qty >= it.bulk_qty) p = Math.min(p, it.bulk_price);
  return p;
}

export interface Totals {
  subtotal: number;
  discount: number;
  total: number;
  roundoff: number;
  items: number;
  saved: number; // below MRP
}

/** Same arithmetic as SaleService::insert: line amounts, discount, round to the rupee. */
export function totals(c: Cart, pointValue: number): Totals {
  const subtotal = c.lines.reduce((a, l) => a + lineAmount(l.qty, l.price), 0);
  const discount = c.discount + c.redeem * pointValue;
  const net = subtotal - discount;
  const total = net >= 0 ? Math.floor((2 * net + 100) / 200) * 100 : 0;
  const saved = c.lines.reduce((a, l) => a + (l.mrp ? Math.max(0, lineAmount(l.qty, l.mrp) - lineAmount(l.qty, l.price)) : 0), 0);
  return { subtotal, discount, total, roundoff: total - net, items: c.lines.length, saved };
}

/** Add one scan of an item: +1 for packed goods; loose goods get a new line to type the weight into. */
export function addItem(c: Cart, it: Item): { cart: Cart; index: number; loose: boolean } {
  const loose = ["kg", "ltr", "mtr"].includes(it.unit);
  const lines = [...c.lines];
  let i = lines.findIndex((l) => l.item_id === it.id);
  if (i < 0) {
    lines.push({ item_id: it.id, name: it.name, unit: it.unit, mrp: it.mrp, price: it.price, qty: 1000 });
    i = lines.length - 1;
  } else if (!loose) {
    lines[i] = { ...lines[i], qty: lines[i].qty + 1000 };
  }
  const line = lines[i];
  if (!line.manual) lines[i] = { ...line, price: bestPrice(it, line.qty) };
  return { cart: { ...c, lines }, index: i, loose };
}

export function updateLine(c: Cart, index: number, patch: Partial<CartLine>, item?: Item): Cart {
  const lines = [...c.lines];
  let line = { ...lines[index], ...patch };
  if ("price" in patch) line.manual = true;
  else if ("qty" in patch && item && !line.manual) line = { ...line, price: bestPrice(item, line.qty) };
  lines[index] = line;
  return { ...c, lines };
}

/** What the customer screen (/display) shows. Same computer, so localStorage + BroadcastChannel. */
export interface DisplayState {
  shop: string;
  upi: string;
  total: number;
  discount: number;
  saved: number;
  lines: { name: string; qty: number; unit: string; price: number; amount: number }[];
  paid?: { invoice: string; total: number };
}

export function publishDisplay(state: DisplayState) {
  try {
    localStorage.setItem("pos_display", JSON.stringify(state));
    const ch = new BroadcastChannel("pos_display");
    ch.postMessage(state);
    ch.close();
  } catch {
    /* ignore */
  }
}
