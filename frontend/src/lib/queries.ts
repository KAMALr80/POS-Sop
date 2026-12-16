"use client";

import { useQuery } from "@tanstack/react-query";
import { get } from "./api";
import type { Customer, HeldBill, Item, Settings } from "./types";

export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: () => get<Settings>("settings"), staleTime: 60_000 });

/** All active items; the billing screen searches them locally for instant results. */
export const useItems = () =>
  useQuery({ queryKey: ["items"], queryFn: () => get<Item[]>("items"), staleTime: 30_000, refetchInterval: 60_000 });

export const useCustomers = () => useQuery({ queryKey: ["customers"], queryFn: () => get<Customer[]>("customers"), staleTime: 30_000 });

export const useHeld = () => useQuery({ queryKey: ["held"], queryFn: () => get<HeldBill[]>("held"), refetchInterval: 20_000 });

/** Paise value of one loyalty point from the settings text ("1", "0.5"). */
export function pointValuePaise(st?: Settings): number {
  if (!st) return 0;
  const m = /^(\d*)(?:\.(\d{0,2}))?/.exec(st.point_value ?? "0");
  return m ? Number(m[1] || 0) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : 0;
}

export const loyaltyOn = (st?: Settings) => !!st && Number(st.loyalty_per100) > 0;
