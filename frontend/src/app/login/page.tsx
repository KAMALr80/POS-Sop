"use client";

import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2, ScanBarcode, ShieldCheck, Store, WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormField, TextField } from "@/components/form";
import { ErrorState } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { errorText, get, post } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Session } from "@/lib/types";

interface Boot {
  setup: boolean;
  local: boolean;
  shop: string;
}

function LoginForm({ onDone }: { onDone: (s: Session) => void }) {
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          onDone(await post<Session>("login", { name, pin }));
        } catch (err) {
          setError(errorText(err));
          setPin("");
        } finally {
          setBusy(false);
        }
      }}
    >
      <TextField label="Name or email" value={name} onChange={setName} autoFocus required className="[&_input]:h-11" />
      <TextField label="PIN or password" type="password" value={pin} onChange={setPin} required className="[&_input]:h-11" />
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" className="h-11 text-base" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} Log in
      </Button>
    </form>
  );
}

function SetupForm({ local, onDone }: { local: boolean; onDone: (s: Session) => void }) {
  const [f, setF] = useState({ shop_name: "", scheme: "regular", gstin: "", name: "", pin: "", pin2: "", setup_code: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (f.pin !== f.pin2) return setError("The two PINs do not match");
        setBusy(true);
        setError("");
        try {
          onDone(await post<Session>("setup", f));
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <TextField label="Shop name" value={f.shop_name} onChange={set("shop_name")} autoFocus className="sm:col-span-2" placeholder="Sharma Kirana Store" />
      <FormField label="GST type">
        {(id) => (
          <Select value={f.scheme} onValueChange={set("scheme")}>
            <SelectTrigger id={id} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="regular">Regular GST (tax invoice)</SelectItem>
              <SelectItem value="composition">Composition (bill of supply)</SelectItem>
              <SelectItem value="unregistered">Not GST registered</SelectItem>
            </SelectContent>
          </Select>
        )}
      </FormField>
      <TextField label="GSTIN" value={f.gstin} onChange={(v) => set("gstin")(v.toUpperCase())} placeholder="27ABCDE1234F1Z5" maxLength={15}
        hint={f.scheme === "regular" ? "Needed for tax invoices" : undefined} />
      <TextField label="Your name (owner)" value={f.name} onChange={set("name")} required maxLength={30} className="sm:col-span-2" />
      <TextField label="PIN or password" type="password" value={f.pin} onChange={set("pin")} required minLength={4} hint="At least 4 characters" />
      <TextField label="PIN again" type="password" value={f.pin2} onChange={set("pin2")} required minLength={4} />
      {!local && (
        <TextField
          label="Setup code"
          value={f.setup_code}
          onChange={set("setup_code")}
          inputMode="numeric"
          className="sm:col-span-2"
          hint={<>On the server computer run <code className="font-mono">php artisan pos:setup-code</code> (Docker: <code className="font-mono">docker compose logs api</code>).</>}
        />
      )}
      {error && (
        <Alert variant="destructive" className="sm:col-span-2">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" className="h-11 text-base sm:col-span-2" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} Create owner account and start
      </Button>
    </form>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { user, ready, signIn } = useAuth();
  const boot = useQuery({ queryKey: ["boot"], queryFn: () => get<Boot>("boot"), retry: 1 });
  useEffect(() => {
    if (ready && user) router.replace("/billing");
  }, [ready, user, router]);
  const done = (s: Session) => {
    signIn(s);
    router.replace("/billing");
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="from-primary relative hidden overflow-hidden bg-gradient-to-br to-[oklch(0.33_0.07_200)] p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-white/15 backdrop-blur">
            <Store className="size-5" />
          </div>
          <span className="text-lg font-semibold">Kirana POS</span>
        </div>
        <div className="mt-auto max-w-md">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">Fast billing, honest stock, clear numbers.</h2>
          <ul className="mt-8 space-y-4 text-white/85">
            {[
              [ScanBarcode, "Scan, bill and print in seconds from every counter"],
              [ShieldCheck, "GST invoices, credit notes and owner-only controls"],
              [BarChart3, "Daily sales, profit and stock alerts at a glance"],
              [WifiOff, "Runs on your shop network, no internet needed"],
            ].map(([Icon, text]) => {
              const I = Icon as typeof Store;
              return (
                <li key={text as string} className="flex items-center gap-3">
                  <span className="grid size-8 place-items-center rounded-lg bg-white/12">
                    <I className="size-4" />
                  </span>
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-white/8 blur-2xl" />
      </div>

      <div className="flex min-h-screen flex-col lg:min-h-0 lg:items-center lg:justify-center lg:p-10">
        {/* phones and tablets: a branded header, the form on a sheet below it, like an app start screen */}
        <div className="from-primary relative overflow-hidden bg-gradient-to-br to-[oklch(0.33_0.07_200)] px-6 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-16 text-white lg:hidden">
          <div className="pointer-events-none absolute -top-16 -right-16 size-56 rounded-full bg-white/10 blur-2xl" />
          <div className="grid size-14 place-items-center rounded-2xl bg-white/15 shadow-lg backdrop-blur">
            <Store className="size-7" />
          </div>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight">Kirana POS</h1>
          <p className="mt-1.5 max-w-xs text-sm text-white/80">Fast billing, honest stock, clear numbers. Works on your shop network.</p>
        </div>
        <div className="bg-background relative -mt-8 flex flex-1 justify-center rounded-t-[2rem] px-4 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-10 lg:mt-0 lg:w-full lg:flex-none lg:rounded-none lg:p-0">
        <Card className="w-full max-w-md border-0 shadow-none sm:border sm:shadow-sm data-[wide=true]:max-w-xl max-sm:self-start max-sm:bg-transparent max-sm:ring-0" data-wide={boot.data?.setup ? "true" : "false"}>
          {boot.isPending ? (
            <CardContent className="space-y-4 py-8">
              <Skeleton className="h-7 w-40" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </CardContent>
          ) : boot.isError ? (
            <CardContent>
              <ErrorState error={boot.error} retry={() => boot.refetch()} />
            </CardContent>
          ) : (
            <>
              <CardHeader>
                <CardTitle className="text-2xl">{boot.data.setup ? "Set up your shop" : boot.data.shop}</CardTitle>
                <CardDescription>
                  {boot.data.setup ? "First time here: create the owner account. Staff logins come later in Settings." : "Log in to start billing."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {boot.data.setup ? <SetupForm local={boot.data.local} onDone={done} /> : <LoginForm onDone={done} />}
              </CardContent>
            </>
          )}
        </Card>
        </div>
      </div>
    </div>
  );
}
