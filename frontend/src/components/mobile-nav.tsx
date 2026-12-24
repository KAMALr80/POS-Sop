"use client";

import { useQuery } from "@tanstack/react-query";
import { Ellipsis, Lock, LogOut, Monitor, Moon, Store, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useState } from "react";
import { BUILT, NAV, type NavItem } from "@/components/nav";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { get } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useIsClient } from "@/lib/client";
import { counterName } from "@/lib/counter";
import { useSubscription } from "@/lib/subscription";
import type { Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

// Phones (below md) get an app layout: a compact title bar on top, four tabs and "More" at the bottom.
// Tablets and computers keep the sidebar (app-shell.tsx).

const ALL = NAV.flatMap((g) => g.items);
const byHref = (href: string) => ALL.find((i) => i.href === href) as NavItem;
const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

/** Short tab names: the bar has room for about ten characters each. */
const SHORT: Record<string, string> = { "/billing": "Billing", "/bills": "Bills", "/inventory": "Stock", "/dashboard": "Dashboard", "/customers": "Customers" };

function useTabs(): NavItem[] {
  const { isOwner } = useAuth();
  return ["/billing", "/bills", "/inventory", isOwner ? "/dashboard" : "/customers"].map(byHref);
}

export function MobileTopBar() {
  const pathname = usePathname();
  const page = ALL.find((i) => isActive(pathname, i.href));
  const Icon = page?.icon ?? Store;
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => get<Settings>("settings") });
  const { user } = useAuth();
  return (
    <header className="bg-background/80 supports-[backdrop-filter]:bg-background/65 sticky top-0 z-30 border-b border-border/70 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
      <div className="flex h-14 items-center gap-3 px-4">
        <span className="bg-primary text-primary-foreground grid size-9 shrink-0 place-items-center rounded-xl shadow-sm shadow-primary/30">
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <h2 className="truncate text-[17px] font-semibold tracking-tight">{page?.label ?? "Kirana POS"}</h2>
          <p className="text-muted-foreground truncate text-xs">{data?.shop_name ?? " "}</p>
        </div>
        {user && (
          <span
            className="bg-primary/12 text-primary grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold uppercase"
            aria-label={`Logged in as ${user.name}`}
          >
            {user.name.slice(0, 2)}
          </span>
        )}
      </div>
    </header>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors select-none active:scale-95",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <span className={cn("grid h-8 w-14 place-items-center rounded-full transition-colors duration-200", active && "bg-primary/12")}>
        <Icon className="size-[21px]" strokeWidth={active ? 2.25 : 1.9} />
      </span>
      {SHORT[item.href] ?? item.label}
    </Link>
  );
}

export function MobileTabBar() {
  const pathname = usePathname();
  const tabs = useTabs();
  const [more, setMore] = useState(false);
  const inTabs = tabs.some((t) => isActive(pathname, t.href));
  return (
    <>
      <nav
        aria-label="Tabs"
        className="bg-background/85 supports-[backdrop-filter]:bg-background/70 fixed inset-x-0 bottom-0 z-40 border-t border-border/70 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
      >
        <div className="grid h-16 grid-cols-5">
          {tabs.map((t) => (
            <TabLink key={t.href} item={t} active={isActive(pathname, t.href)} />
          ))}
          <button
            type="button"
            onClick={() => setMore(true)}
            aria-haspopup="dialog"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors select-none active:scale-95",
              !inTabs || more ? "text-primary" : "text-muted-foreground",
            )}
          >
            <span className={cn("grid h-8 w-14 place-items-center rounded-full transition-colors duration-200", (!inTabs || more) && "bg-primary/12")}>
              <Ellipsis className="size-[22px]" />
            </span>
            More
          </button>
        </div>
      </nav>
      <MoreSheet open={more} onOpenChange={setMore} skip={tabs.map((t) => t.href)} />
    </>
  );
}

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Auto", icon: Monitor },
] as const;

function MoreSheet({ open, onOpenChange, skip }: { open: boolean; onOpenChange: (o: boolean) => void; skip: string[] }) {
  const pathname = usePathname();
  const { user, isOwner, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const counter = useIsClient() ? counterName() : "";
  const plan = useSubscription().data;
  const close = () => onOpenChange(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="gap-0 overflow-y-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:hidden">
        <div className="bg-foreground/15 mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full" aria-hidden />
        <SheetTitle className="sr-only">All screens</SheetTitle>
        <SheetDescription className="sr-only">Every screen of the app, the theme and log out.</SheetDescription>
        {user && (
          <div className="bg-muted/60 flex items-center gap-3 rounded-2xl p-3 pr-12">
            <span className="bg-primary text-primary-foreground grid size-11 shrink-0 place-items-center rounded-full text-sm font-semibold uppercase">
              {user.name.slice(0, 2)}
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate font-semibold">{user.name}</p>
              <p className="text-muted-foreground truncate text-xs capitalize">
                {user.role} · {counter}
              </p>
            </div>
          </div>
        )}

        {/* every other screen, in menu order, as an app drawer */}
        <div className="mt-4 grid grid-cols-4 gap-x-1 gap-y-3">
          {ALL.filter((i) => (!i.owner || isOwner) && BUILT.has(i.href) && !skip.includes(i.href)).map((item) => {
            const Icon = item.icon;
            const active = !item.external && isActive(pathname, item.href);
            const locked = !!item.feature && !!plan && !plan.features.includes(item.feature);
            return (
              <Link
                key={item.href}
                href={item.external && locked ? "/subscription" : item.href}
                target={item.external && !locked ? "pos_display" : undefined}
                onClick={close}
                aria-current={active ? "page" : undefined}
                className="flex flex-col items-center gap-1.5 rounded-2xl px-0.5 py-1.5 text-center text-[11px] leading-tight font-medium transition active:scale-95"
              >
                <span
                  className={cn(
                    "relative grid size-13 place-items-center rounded-2xl transition-colors",
                    active ? "bg-primary text-primary-foreground shadow-primary/30 shadow-md" : "bg-primary/10 text-primary",
                  )}
                >
                  <Icon className={cn("size-6", locked && "opacity-50")} />
                  {locked && (
                    <span className="bg-background text-muted-foreground absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border">
                      <Lock className="size-3" aria-label="Not in your plan" />
                    </span>
                  )}
                </span>
                <span className={cn("line-clamp-2", active && "text-primary")}>{item.label}</span>
              </Link>
            );
          })}
        </div>

        <section className="mt-5">
          <h3 className="text-muted-foreground px-1 pb-2 text-[11px] font-semibold tracking-wider uppercase">Appearance</h3>
          <div className="bg-muted grid grid-cols-3 gap-1 rounded-xl p-1" role="radiogroup" aria-label="Theme">
            {THEMES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={cn(
                  "flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition",
                  theme === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                )}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
        </section>

        <button
          type="button"
          onClick={() => {
            close();
            void signOut();
          }}
          className="text-destructive border-destructive/25 bg-destructive/5 mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl border text-sm font-semibold active:scale-[0.99]"
        >
          <LogOut className="size-4" /> Log out
        </button>
      </SheetContent>
    </Sheet>
  );
}
