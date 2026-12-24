"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Loader2, Monitor, Pencil, Plus, Store, UserRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormField, TextField } from "@/components/form";
import { PageHeader } from "@/components/page-header";
import { ErrorState, TableSkeleton } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { download, errorText, get, post, put } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useIsClient } from "@/lib/client";
import { counterName, setCounterName } from "@/lib/counter";
import { today } from "@/lib/money";
import { useSettings } from "@/lib/queries";
import { useFeature, useSubscription } from "@/lib/subscription";
import type { Settings, StaffUser } from "@/lib/types";

export default function SettingsPage() {
  const { isOwner } = useAuth();
  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader title="Settings" description={isOwner ? "This counter, the shop, staff logins and backups." : "Settings for this counter."} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <CounterCard />
          {isOwner && <ShopCard />}
        </div>
        {isOwner && (
          <div className="flex flex-col gap-5">
            <StaffCard />
            <BackupCard />
          </div>
        )}
      </div>
    </div>
  );
}

function CounterCard() {
  const client = useIsClient();
  const [name, setName] = useState<string | null>(null);
  const value = name ?? (client ? counterName() : "");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Monitor className="text-muted-foreground size-4" /> This counter
        </CardTitle>
        <CardDescription>Each computer or tablet has its own name. It is printed on bills.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setCounterName(value);
            setName(null);
            toast.success(`This device is now “${counterName()}”`);
          }}
        >
          <TextField label="Counter name" value={value} onChange={setName} maxLength={20} className="flex-1" />
          <Button type="submit" variant="secondary" disabled={name === null}>
            Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

const FIELDS: { key: keyof Settings; label: string; hint?: string; span?: boolean; options?: [string, string][] }[] = [
  { key: "shop_name", label: "Shop name", span: true },
  { key: "address", label: "Address", span: true },
  { key: "phone", label: "Phone" },
  { key: "state", label: "State", hint: "Place of supply, e.g. 27-Maharashtra" },
  {
    key: "scheme",
    label: "GST type",
    options: [
      ["regular", "Regular GST (tax invoice)"],
      ["composition", "Composition (bill of supply)"],
      ["unregistered", "Not GST registered"],
    ],
  },
  { key: "gstin", label: "GSTIN" },
  { key: "upi_id", label: "UPI ID", hint: "For the payment QR, e.g. shop@okbank" },
  {
    key: "paper",
    label: "Receipt printer",
    options: [
      ["80", "80 mm thermal"],
      ["58", "58 mm thermal"],
      ["A4", "A4"],
    ],
  },
  { key: "footer", label: "Receipt footer", span: true },
  { key: "loyalty_per100", label: "Loyalty points per ₹100", hint: "0 turns points off" },
  { key: "point_value", label: "Value of 1 point ₹" },
  {
    key: "block_negative_stock",
    label: "When stock runs out",
    options: [
      ["0", "Allow billing"],
      ["1", "Block billing"],
    ],
  },
];

function ShopCard() {
  const qc = useQueryClient();
  const settings = useSettings();
  const loyalty = useFeature("loyalty");
  const fields = loyalty ? FIELDS : FIELDS.filter((f) => f.key !== "loyalty_per100" && f.key !== "point_value");
  const [draft, setDraft] = useState<Partial<Settings>>({});
  const v = (k: keyof Settings) => (draft[k] ?? settings.data?.[k] ?? "") as string;
  const changed = Object.keys(draft).length > 0;
  const save = useMutation({
    mutationFn: () => put<Settings>("settings", draft),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      setDraft({});
      toast.success("Shop settings saved");
    },
    onError: (e) => toast.error(errorText(e)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Store className="text-muted-foreground size-4" /> Shop
        </CardTitle>
        <CardDescription>Printed on every bill. Changes are written to the audit log.</CardDescription>
      </CardHeader>
      <CardContent>
        {settings.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : settings.isError ? (
          <ErrorState error={settings.error} retry={() => settings.refetch()} />
        ) : (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            {fields.map((f) =>
              f.options ? (
                <FormField key={f.key} label={f.label} hint={f.hint} className={f.span ? "sm:col-span-2" : undefined}>
                  {(id) => (
                    <Select value={v(f.key)} onValueChange={(x) => setDraft((d) => ({ ...d, [f.key]: x }))}>
                      <SelectTrigger id={id} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {f.options?.map(([o, l]) => (
                          <SelectItem key={o} value={o}>
                            {l}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </FormField>
              ) : (
                <TextField
                  key={f.key}
                  label={f.label}
                  hint={f.hint}
                  value={v(f.key)}
                  onChange={(x) => setDraft((d) => ({ ...d, [f.key]: f.key === "gstin" ? x.toUpperCase() : x }))}
                  className={f.span ? "sm:col-span-2" : undefined}
                  inputMode={f.key === "loyalty_per100" || f.key === "point_value" ? "decimal" : undefined}
                />
              ),
            )}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" disabled={!changed || save.isPending} onClick={() => setDraft({})}>
                Undo changes
              </Button>
              <Button type="submit" disabled={!changed || save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" />} Save settings
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function StaffCard() {
  const { user } = useAuth();
  const users = useQuery({ queryKey: ["users"], queryFn: () => get<StaffUser[]>("users") });
  const [editing, setEditing] = useState<StaffUser | null | "new">(null);
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="flex flex-row items-start justify-between gap-3 border-b pb-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <UserRound className="text-muted-foreground size-4" /> Staff
          </CardTitle>
          <CardDescription className="mt-1.5">Cashiers bill and take payments; owners also see profit, returns and settings.</CardDescription>
        </div>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus /> New user
        </Button>
      </CardHeader>
      {users.isPending ? (
        <TableSkeleton rows={2} cols={3} />
      ) : users.isError ? (
        <ErrorState error={users.error} retry={() => users.refetch()} />
      ) : (
        <Table>
          <TableBody>
            {users.data.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="pl-6 font-medium">
                  {u.name} {u.id === user?.id && <span className="text-muted-foreground text-xs font-normal">(you)</span>}
                  {u.email && <span className="text-muted-foreground block text-xs font-normal">{u.email}</span>}
                </TableCell>
                <TableCell className="capitalize">{u.role}</TableCell>
                <TableCell>{u.active ? <Badge variant="secondary">Active</Badge> : <Badge variant="destructive">Disabled</Badge>}</TableCell>
                <TableCell className="pr-6 text-right">
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${u.name}`} onClick={() => setEditing(u)}>
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <UserDialog user={editing} self={user?.id} onClose={() => setEditing(null)} />
    </Card>
  );
}

function UserDialog({ user, self, onClose }: { user: StaffUser | null | "new"; self?: number; onClose: () => void }) {
  const qc = useQueryClient();
  const isNew = user === "new";
  const u = isNew ? null : user;
  const [f, setF] = useState({ name: "", pin: "", role: "cashier", active: true });
  const [shownFor, setShownFor] = useState<StaffUser | null | "new">(null);
  const [error, setError] = useState("");
  if (shownFor !== user) {
    setShownFor(user);
    setError("");
    if (user) setF({ name: u?.name ?? "", pin: "", role: u?.role ?? "cashier", active: u?.active ?? true });
  }
  const save = useMutation({
    mutationFn: () =>
      isNew
        ? post("users", { name: f.name, pin: f.pin, role: f.role })
        : put(`users/${u?.id}`, { role: f.role, active: f.active ? 1 : 0, ...(f.pin ? { pin: f.pin } : {}) }),
    onSuccess: () => {
      toast.success(isNew ? "User added" : "User updated");
      void qc.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const me = u?.id === self;
  // with a provider admin, owner logins are changed only in the admin console (the server checks it)
  const managed = !!useSubscription().data?.admin_managed;
  const locked = managed && u?.role === "owner";
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isNew ? "New user" : u?.name}</DialogTitle>
          <DialogDescription>{isNew ? "They log in with this name and PIN." : "A changed PIN or a disabled login ends their open sessions."}</DialogDescription>
        </DialogHeader>
        <form
          id="user-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          {isNew && <TextField label="Name" value={f.name} onChange={(name) => setF((x) => ({ ...x, name }))} required maxLength={30} autoFocus />}
          {locked && (
            <Alert>
              <AlertDescription>The email and password of an owner are changed by your POS provider.</AlertDescription>
            </Alert>
          )}
          <TextField
            disabled={locked}
            label={isNew ? "PIN or password" : "New PIN"}
            type="password"
            value={f.pin}
            onChange={(pin) => setF((x) => ({ ...x, pin }))}
            required={isNew}
            minLength={4}
            placeholder={isNew ? "At least 4 characters" : "Leave blank to keep"}
            autoComplete="new-password"
          />
          <FormField label="Role">
            {(id) => (
              <Select value={f.role} onValueChange={(role) => setF((x) => ({ ...x, role }))} disabled={me || locked}>
                <SelectTrigger id={id} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cashier">Cashier</SelectItem>
                  {(!managed || locked) && <SelectItem value="owner">Owner</SelectItem>}
                </SelectContent>
              </Select>
            )}
          </FormField>
          {!isNew && (
            <Label className="flex items-center justify-between rounded-lg border p-3 text-sm font-normal">
              <span>
                Can log in
                {me && <span className="text-muted-foreground block text-xs">You cannot disable yourself.</span>}
              </span>
              <Switch checked={f.active} disabled={me || locked} onCheckedChange={(active) => setF((x) => ({ ...x, active }))} />
            </Label>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" disabled={save.isPending || locked}>
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BackupCard() {
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <DatabaseBackup className="text-muted-foreground size-4" /> Backup
        </CardTitle>
        <CardDescription>
          The server saves a backup every day at 1 pm and 10:30 pm and keeps the last 60. Once a week, download one and keep it on a pen drive.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Button
          variant="outline"
          className="self-start"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await download("backup", `pos-backup-${today()}.sql`);
              toast.success("Backup downloaded");
            } catch (e) {
              toast.error(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="animate-spin" /> : <DatabaseBackup />} Download backup now
        </Button>
        <p className="text-muted-foreground text-xs">
          To restore, on the server computer run <code className="font-mono">php artisan pos:restore &lt;file&gt;</code>. It saves a backup of the current data
          first.
        </p>
      </CardContent>
    </Card>
  );
}
