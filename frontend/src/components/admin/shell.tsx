"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgePercent,
  Bell,
  CircleUser,
  Ellipsis,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  type LucideIcon,
  Monitor,
  Moon,
  QrCode,
  ReceiptIndianRupee,
  ShieldCheck,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/form";
import { ErrorState } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { adminGet, adminPost, adminSession, type AdminSession, ring, unlockSound, useAdmin, usePulse } from "@/lib/admin";
import { errorText } from "@/lib/api";
import { useIsClient } from "@/lib/client";
import { money } from "@/lib/money";
import { cn } from "@/lib/utils";

const PAGES: { href: string; label: string; short?: string; icon: LucideIcon }[] = [
  { href: "/admin", label: "Overview", short: "Home", icon: LayoutDashboard },
  { href: "/admin/payments", label: "Payments", icon: ReceiptIndianRupee },
  { href: "/admin/plans", label: "Plans", icon: Layers },
  { href: "/admin/setup", label: "UPI and alerts", short: "UPI", icon: QrCode },
  { href: "/admin/coupons", label: "Coupons", icon: BadgePercent },
  { href: "/admin/logins", label: "Shop logins", icon: KeyRound },
  { href: "/admin/activity", label: "Alerts and activity", icon: History },
  { href: "/admin/account", label: "My account", icon: CircleUser },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const ready = useIsClient();
  const s = useAdmin();
  if (!ready)
    return (
      <div className="grid min-h-screen place-items-center">
        <Skeleton className="h-8 w-40" />
      </div>
    );
  return s ? <Console session={s}>{children}</Console> : <SignIn />;
}

function SignIn() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ["admin-boot"], queryFn: () => adminGet<{ setup: boolean; local: boolean }>("boot"), retry: 1 });
  const [f, setF] = useState({ name: "", email: "", password: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const setup = boot.data?.setup;
  return (
    <div className="bg-sidebar grid min-h-screen place-items-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <span className="bg-primary text-primary-foreground mb-2 grid size-12 place-items-center rounded-2xl">
            <ShieldCheck className="size-6" />
          </span>
          <CardTitle className="text-2xl">Admin console</CardTitle>
          <CardDescription>
            {setup ? "First time here: create the admin account. It approves payments and controls every login." : "For the POS provider. Shop owners and cashiers use the normal login."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {boot.isPending ? (
            <Skeleton className="h-40" />
          ) : boot.isError ? (
            <ErrorState error={boot.error} retry={() => boot.refetch()} />
          ) : setup && !boot.data.local ? (
            <Alert>
              <AlertDescription>
                Create the admin account on the server computer: open this page there, or run{" "}
                <code className="font-mono">php artisan pos:admin you@example.com</code> in the backend folder.
              </AlertDescription>
            </Alert>
          ) : (
            <form
              className="flex flex-col gap-4 [&_input]:h-11"
              onSubmit={async (e) => {
                e.preventDefault();
                if (setup && f.password !== f.again) return setError("The two passwords do not match");
                setBusy(true);
                setError("");
                unlockSound();
                try {
                  const s = await adminPost<AdminSession>(setup ? "setup" : "login", { name: f.name, email: f.email, password: f.password });
                  qc.removeQueries({ queryKey: ["admin"] });
                  adminSession.set(s);
                } catch (err) {
                  setError(errorText(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {setup && <TextField label="Your name" value={f.name} onChange={set("name")} required maxLength={40} autoFocus />}
              <TextField label="Email" type="email" value={f.email} onChange={set("email")} required autoFocus={!setup} autoComplete="username" />
              <TextField label="Password" type="password" value={f.password} onChange={set("password")} required minLength={setup ? 8 : undefined} hint={setup ? "At least 8 characters" : undefined}
                autoComplete={setup ? "new-password" : "current-password"} />
              {setup && <TextField label="Password again" type="password" value={f.again} onChange={set("again")} required autoComplete="new-password" />}
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <Button type="submit" size="lg" className="h-11 text-base" disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} {setup ? "Create admin account" : "Sign in"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Rings, shows a message and a system notification when a new payment is sent. */
function useAlerts() {
  const pulse = usePulse().data;
  const qc = useQueryClient();
  const router = useRouter();
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const unlock = () => unlockSound();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  useEffect(() => {
    if (!pulse) return;
    document.title = pulse.pending ? `(${pulse.pending}) Payment to check` : "Admin console · Kirana POS";
    if (seen.current !== null && pulse.latest_alert > seen.current && pulse.latest) {
      const text = `${money(pulse.latest.amount)} for ${pulse.latest.plan_name}${pulse.latest.utr ? `, UTR ${pulse.latest.utr}` : ""}`;
      ring();
      toast.info("Payment to check", { description: text, duration: 30_000, action: { label: "Open", onClick: () => router.push("/admin/payments") } });
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("Payment to check", { body: text, tag: "pos-payment" });
        } catch {
          /* phones allow this only from a service worker; the sound and message still show */
        }
      }
      void qc.invalidateQueries({ queryKey: ["admin"], predicate: (q) => q.queryKey[1] !== "pulse" });
    }
    seen.current = pulse.latest_alert;
  }, [pulse, qc, router]);
  return pulse;
}

function Console({ session: s, children }: { session: AdminSession; children: React.ReactNode }) {
  const pathname = usePathname();
  const pulse = useAlerts();
  const [more, setMore] = useState(false);
  const page = PAGES.find((p) => p.href === pathname) ?? PAGES[0];
  const signOut = async () => {
    try {
      await adminPost("logout");
    } catch {
      /* the session may already be gone */
    }
    adminSession.set(null);
  };
  const badge = (href: string) => (href === "/admin/payments" ? (pulse?.pending ?? 0) : href === "/admin/activity" ? (pulse?.unread ?? 0) : 0);
  const tabs = PAGES.slice(0, 4);
  return (
    <div className="flex min-h-screen">
      <aside className="bg-sidebar border-sidebar-border sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r max-lg:w-[72px] md:flex">
        <div className="flex h-14 items-center gap-2.5 px-4 max-lg:justify-center">
          <span className="bg-sidebar-primary text-sidebar-primary-foreground grid size-8 shrink-0 place-items-center rounded-lg">
            <ShieldCheck className="size-[18px]" />
          </span>
          <div className="leading-tight max-lg:hidden">
            <p className="text-sidebar-accent-foreground text-sm font-semibold">Admin console</p>
            <p className="text-sidebar-foreground/60 text-xs">Kirana POS</p>
          </div>
        </div>
        <nav aria-label="Admin" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-3">
          {PAGES.map((p) => {
            const active = p.href === page.href;
            const n = badge(p.href);
            return (
              <Link
                key={p.href}
                href={p.href}
                aria-current={active ? "page" : undefined}
                title={p.label}
                className={cn(
                  "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring relative flex h-10 items-center gap-3 rounded-lg px-2 text-sm font-medium outline-none focus-visible:ring-2 max-lg:justify-center",
                  active && "bg-sidebar-accent text-sidebar-accent-foreground",
                )}
              >
                <p.icon className={cn("size-[18px] shrink-0", active && "text-sidebar-primary")} />
                <span className="truncate max-lg:sr-only">{p.label}</span>
                {n > 0 && (
                  <span className="bg-destructive ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold text-white max-lg:absolute max-lg:top-0 max-lg:right-0">
                    {n}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="border-sidebar-border border-t p-3">
          <Button variant="ghost" className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground w-full justify-start max-lg:justify-center" onClick={() => void signOut()}>
            <LogOut /> <span className="max-lg:sr-only">Sign out</span>
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-background/85 sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 pt-[env(safe-area-inset-top)] backdrop-blur max-md:h-[calc(3.5rem+env(safe-area-inset-top))] md:px-6">
          <span className="bg-primary text-primary-foreground grid size-9 shrink-0 place-items-center rounded-xl md:hidden">
            <page.icon className="size-[18px]" />
          </span>
          <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-tight">{page.label}</h1>
          {!!pulse?.pending && pathname !== "/admin/payments" && (
            <Button asChild size="sm" variant="destructive">
              <Link href="/admin/payments">
                <Bell /> {pulse.pending} to check
              </Link>
            </Button>
          )}
          <p className="text-muted-foreground truncate text-sm max-md:hidden">{s.admin.name}</p>
        </header>
        <main className="mx-auto flex w-full max-w-6xl min-w-0 flex-1 flex-col gap-5 p-4 max-md:pb-[calc(5rem+env(safe-area-inset-bottom))] md:p-6">{children}</main>

        <nav aria-label="Tabs" className="bg-background/90 fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
          <div className="grid h-16 grid-cols-5">
            {tabs.map((p) => (
              <Tab key={p.href} icon={p.icon} label={p.short ?? p.label} active={p.href === page.href} n={badge(p.href)} href={p.href} />
            ))}
            <Tab icon={Ellipsis} label="More" active={!tabs.includes(page)} n={pulse?.unread ?? 0} onClick={() => setMore(true)} />
          </div>
        </nav>
        <Sheet open={more} onOpenChange={setMore}>
          <SheetContent side="bottom" className="gap-0 overflow-y-auto px-4 pt-5 pb-[max(1rem,env(safe-area-inset-bottom))] md:hidden">
            <SheetTitle>{s.admin.name}</SheetTitle>
            <SheetDescription>{s.admin.email}</SheetDescription>
            <div className="mt-4 flex flex-col">
              {PAGES.slice(4).map((p) => (
                <Link key={p.href} href={p.href} onClick={() => setMore(false)} className="flex h-12 items-center gap-3 border-b text-[15px] font-medium">
                  <p.icon className="text-primary size-5" /> {p.label}
                  {badge(p.href) > 0 && <span className="bg-destructive ml-auto rounded-full px-2 text-xs font-semibold text-white">{badge(p.href)}</span>}
                </Link>
              ))}
            </div>
            <ThemeChoice className="mt-4" />
            <Button variant="outline" className="text-destructive mt-4 h-11" onClick={() => void signOut()}>
              <LogOut /> Sign out
            </Button>
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}

function Tab({ icon: Icon, label, active, n, href, onClick }: { icon: LucideIcon; label: string; active: boolean; n: number; href?: string; onClick?: () => void }) {
  const cls = cn("flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium active:scale-95", active ? "text-primary" : "text-muted-foreground");
  const body = (
    <>
      <span className={cn("relative grid h-8 w-14 place-items-center rounded-full", active && "bg-primary/12")}>
        <Icon className="size-[21px]" />
        {n > 0 && <span className="bg-destructive absolute -top-0.5 right-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold text-white">{n}</span>}
      </span>
      {label}
    </>
  );
  return href ? (
    <Link href={href} aria-current={active ? "page" : undefined} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" aria-haspopup="dialog" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

export function ThemeChoice({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <div className={cn("bg-muted grid grid-cols-3 gap-1 rounded-xl p-1", className)} role="radiogroup" aria-label="Theme">
      {(
        [
          ["light", "Light", Sun],
          ["dark", "Dark", Moon],
          ["system", "Auto", Monitor],
        ] as const
      ).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => setTheme(value)}
          className={cn("flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium", theme === value ? "bg-background shadow-sm" : "text-muted-foreground")}
        >
          <Icon className="size-4" /> {label}
        </button>
      ))}
    </div>
  );
}
