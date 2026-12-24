"use client";

import { useQuery } from "@tanstack/react-query";
import { Lock, LogOut, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Store, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MobileTabBar, MobileTopBar } from "@/components/mobile-nav";
import { PlanBanner, PlanLocked } from "@/components/plan-gate";
import { BUILT, NAV, type NavItem } from "@/components/nav";
import { EmptyState } from "@/components/states";
import { get } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useIsClient, useMediaQuery } from "@/lib/client";
import { counterName } from "@/lib/counter";
import { useSubscription } from "@/lib/subscription";
import type { Settings } from "@/lib/types";
import { cn } from "@/lib/utils";

function NavLinks({ collapsed }: { collapsed: boolean }) {
  const pathname = usePathname();
  const { isOwner } = useAuth();
  const plan = useSubscription().data;
  const visible = (i: NavItem) => (!i.owner || isOwner) && BUILT.has(i.href);
  return (
    <nav className="flex flex-col gap-5 px-3 py-4" aria-label="Main">
      {NAV.map((group) => {
        const items = group.items.filter(visible);
        if (!items.length) return null;
        return (
          <div key={group.title} className="flex flex-col gap-0.5">
            {!collapsed && (
              <p className="text-sidebar-foreground/50 px-2 pb-1 text-[11px] font-semibold tracking-wider uppercase">
                {group.title}
              </p>
            )}
            {items.map((item) => {
              const active = !item.external && (pathname === item.href || pathname.startsWith(item.href + "/"));
              const Icon = item.icon;
              const locked = !!item.feature && !!plan && !plan.features.includes(item.feature);
              const link = (
                <Link
                  key={item.href}
                  href={item.external && locked ? "/subscription" : item.href}
                  target={item.external && !locked ? "pos_display" : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex h-9 items-center gap-3 rounded-lg px-2 text-sm font-medium transition-colors",
                    "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    "focus-visible:ring-sidebar-ring outline-none focus-visible:ring-2",
                    active && "bg-sidebar-accent text-sidebar-accent-foreground",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-[18px] shrink-0",
                      active ? "text-sidebar-primary" : "text-sidebar-foreground/60 group-hover:text-sidebar-foreground",
                    )}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && locked && <Lock className="text-sidebar-foreground/40 ml-auto size-3.5" aria-label="Not in your plan" />}
                </Link>
              );
              return collapsed ? (
                <Tooltip key={item.href}>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              ) : (
                link
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => get<Settings>("settings") });
  return (
    <div className={cn("flex h-14 items-center gap-2.5 px-4", collapsed && "justify-center px-0")}>
      <div className="bg-sidebar-primary text-sidebar-primary-foreground grid size-8 shrink-0 place-items-center rounded-lg">
        <Store className="size-[18px]" />
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="text-sidebar-accent-foreground truncate text-sm font-semibold">
            {data?.shop_name ?? <Skeleton className="bg-sidebar-accent h-4 w-28" />}
          </div>
          <p className="text-sidebar-foreground/60 text-xs">Kirana POS</p>
        </div>
      )}
    </div>
  );
}

function ThemeMenu() {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Theme">
              <Sun className="scale-100 dark:scale-0" />
              <Moon className="absolute scale-0 dark:scale-100" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Light or dark</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light">
            <Sun /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon /> Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor /> Same as computer
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const counter = useIsClient() ? counterName() : "";
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-2">
          <span className="bg-primary/12 text-primary grid size-7 place-items-center rounded-full text-xs font-semibold uppercase">
            {user.name.slice(0, 2)}
          </span>
          <span className="hidden text-left leading-tight sm:block">
            <span className="block text-sm font-medium">{user.name}</span>
            <span className="text-muted-foreground block text-[11px] capitalize">
              {user.role} · {counter}
            </span>
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel className="font-normal">
          <p className="font-medium">{user.name}</p>
          <p className="text-muted-foreground text-xs capitalize">
            {user.role} · {counter}
          </p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Pages this person or this plan cannot open explain why, instead of failing on 403s and 402s. */
function PageGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isOwner } = useAuth();
  const plan = useSubscription().data;
  const page = NAV.flatMap((g) => g.items).find((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
  if (page?.owner && !isOwner) {
    return (
      <EmptyState
        icon={Lock}
        title={`${page.label} is for the owner`}
        hint="Ask the owner to open this page, or log in with an owner account."
        action={
          <Button asChild variant="outline">
            <Link href="/billing">Go to billing</Link>
          </Button>
        }
        className="flex-1"
      />
    );
  }
  if (page?.feature && plan && !plan.features.includes(page.feature)) return <PlanLocked label={page.label} />;
  return children;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  // the shell only renders after hydration (ready), so localStorage can be read here
  const [toggled, setToggled] = useState<boolean | null>(null);
  const chosen = toggled ?? (ready && localStorage.getItem("pos_nav_collapsed") === "1");
  // tablets get the icon rail so the billing screen keeps its width
  const wide = useMediaQuery("(min-width: 1280px)");
  const collapsed = chosen || !wide;

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  const toggle = () => {
    localStorage.setItem("pos_nav_collapsed", chosen ? "0" : "1");
    setToggled(!chosen);
  };

  if (!ready || !user) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Skeleton className="h-8 w-40" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside
        className={cn(
          "bg-sidebar border-sidebar-border sticky top-0 hidden h-screen shrink-0 flex-col border-r transition-[width] duration-200 md:flex",
          collapsed ? "w-[68px]" : "w-60",
        )}
      >
        <Brand collapsed={collapsed} />
        <div className="flex-1 overflow-y-auto">
          <NavLinks collapsed={collapsed} />
        </div>
        <div className={cn("border-sidebar-border border-t p-3", !wide && "hidden")}>
          <Button
            variant="ghost"
            size={collapsed ? "icon" : "sm"}
            onClick={toggle}
            className={cn(
              "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground w-full",
              !collapsed && "justify-start",
            )}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            {!collapsed && "Collapse"}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar />
        <header className="bg-background/85 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 hidden h-14 items-center gap-2 border-b px-5 backdrop-blur md:flex">
          <div className="flex-1" />
          <ThemeMenu />
          <UserMenu />
        </header>
        <PlanBanner />
        <main className="flex min-w-0 flex-1 flex-col max-md:pb-[calc(4rem+env(safe-area-inset-bottom))]">
          {/* a soft fade between screens on phones; opacity only, so fixed bars inside stay put */}
          <div key={pathname} className="flex min-w-0 flex-1 flex-col max-md:animate-[page-in_180ms_ease-out]">
            <PageGate>{children}</PageGate>
          </div>
        </main>
        <MobileTabBar />
      </div>
    </div>
  );
}
