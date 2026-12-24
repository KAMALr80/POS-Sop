"use client";

import { useQuery } from "@tanstack/react-query";
import { get } from "./api";
import { useAuth } from "./auth";
import type { FeatureKey, SubscriptionStatus } from "./types";

/** The shop's plan. Asked again every minute, so an approval switches the screens on by itself. */
export function useSubscription() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["subscription"],
    queryFn: () => get<SubscriptionStatus>("subscription"),
    enabled: !!user,
    staleTime: 20_000,
    // quicker while the owner waits for an approval
    refetchInterval: (q) => (q.state.data?.waiting ? 10_000 : 60_000),
  });
}

/** Whether the plan includes a feature. True while loading; the server has the last word. */
export function useFeature(key: FeatureKey | undefined): boolean {
  const { data } = useSubscription();
  return !key || !data || data.features.includes(key);
}

/** 365 -> "year", 90 -> "3 months", 45 -> "45 days" */
export function periodText(days: number): string {
  if (days === 365 || days === 366) return "year";
  if (days % 365 === 0) return `${days / 365} years`;
  if (days === 30) return "month";
  if (days % 30 === 0) return `${days / 30} months`;
  return days === 1 ? "day" : `${days} days`;
}

export const limitText = (n: number, one: string, many: string) => (n === 0 ? `Unlimited ${many}` : `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`);
