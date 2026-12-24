"use client";

import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { request, sessionStore } from "./api";
import type { FeatureInfo, OrderStatus, Plan, Role, SubscriptionOrder, SubscriptionState } from "./types";

/** The POS provider's console: its own login, apart from the shop's. */
export interface AdminUser {
  id: number;
  name: string;
  email: string;
}
export interface AdminSession {
  token: string;
  admin: AdminUser;
}
export const adminSession = sessionStore<AdminSession>("pos_admin_session");

let cached: { raw: string | null; value: AdminSession | null } = { raw: null, value: null };
function snapshot() {
  const raw = localStorage.getItem(adminSession.key);
  if (raw !== cached.raw) cached = { raw, value: adminSession.get() };
  return cached.value;
}
export const useAdmin = () =>
  useSyncExternalStore(
    (cb) => adminSession.subscribe(cb),
    snapshot,
    () => null,
  );

type Store = Parameters<typeof request>[0];
const store = adminSession as unknown as Store;
export const adminGet = <T>(path: string) => request<T>(store, `admin/${path}`);
export const adminPost = <T>(path: string, body: unknown = {}) => request<T>(store, `admin/${path}`, "POST", body);
export const adminPut = <T>(path: string, body: unknown = {}) => request<T>(store, `admin/${path}`, "PUT", body);

export interface AdminOverview {
  shop: string;
  has_shop: boolean;
  state: SubscriptionState;
  usage: { users: number; items: number };
  pending: SubscriptionOrder[];
  unread: number;
  revenue_month: number;
  revenue_total: number;
  approved: number;
  months: { month: string; amount: number }[];
  by_plan: { name: string; orders: number; amount: number }[];
  can_pay: boolean;
}
export interface Pulse {
  pending: number;
  unread: number;
  latest_alert: number;
  latest: { amount: number; plan_name: string; utr: string } | null;
}
export interface AdminPlans {
  plans: Plan[];
  features: FeatureInfo[];
  always: string[];
  current: number;
}
export interface Coupon {
  id: number;
  code: string;
  percent: number;
  flat: number;
  max_uses: number;
  used: number;
  valid_to: string | null;
  active: boolean;
}
export interface PlatformSettings {
  upi_id: string;
  payee: string;
  qr_image: string;
  phone: string;
  whatsapp: string;
  push_url: string;
  grace_days: string;
  trial_days: string;
  gst_bp: string;
  vendor_name: string;
  vendor_gstin: string;
  vendor_address: string;
}
export interface ShopLogin {
  id: number;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}
export interface Notice {
  id: number;
  ts: string;
  title: string;
  body: string;
  order_id: number | null;
  read_at: string | null;
}
export interface AdminLog {
  id: number;
  ts: string;
  admin: string;
  action: string;
  detail: string;
}
export type PaymentFilter = "all" | Extract<OrderStatus, "submitted" | "approved" | "rejected">;

/** Asked every few seconds, also in a background tab, so the bell rings soon after a payment is sent. */
export const usePulse = () =>
  useQuery({ queryKey: ["admin", "pulse"], queryFn: () => adminGet<Pulse>("pulse"), refetchInterval: 6_000, refetchIntervalInBackground: true, staleTime: 0 });

// ---------- bell ----------
let audio: AudioContext | null = null;
/** Browsers allow sound only after a tap or key press on the page. */
export function unlockSound() {
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
}
export function ring() {
  if (!audio || audio.state !== "running") return;
  const at = audio.currentTime;
  [880, 1175, 880, 1175].forEach((f, i) => {
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, at + i * 0.2);
    gain.gain.exponentialRampToValueAtTime(0.25, at + i * 0.2 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + i * 0.2 + 0.18);
    osc.connect(gain).connect(audio!.destination);
    osc.start(at + i * 0.2);
    osc.stop(at + i * 0.2 + 0.19);
  });
}
