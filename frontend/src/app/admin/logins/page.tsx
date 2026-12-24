"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TextField } from "@/components/form";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { adminGet, adminPut, type ShopLogin } from "@/lib/admin";
import { errorText } from "@/lib/api";

export default function LoginsPage() {
  const q = useQuery({ queryKey: ["admin", "users"], queryFn: () => adminGet<ShopLogin[]>("users") });
  const [edit, setEdit] = useState<ShopLogin | null>(null);
  return (
    <>
      <p className="text-muted-foreground text-sm">
        Email and password of everyone in the shop. An owner cannot change an owner login from the shop; only you can. The owner still adds cashiers and sets their PINs.
      </p>
      <Card>
        <CardContent>
          {q.isPending ? (
            <TableSkeleton rows={3} cols={3} />
          ) : q.isError ? (
            <ErrorState error={q.error} retry={() => q.refetch()} />
          ) : !q.data.length ? (
            <EmptyState icon={KeyRound} title="The shop is not set up yet" />
          ) : (
            <ul className="divide-y">
              {q.data.map((u) => (
                <li key={u.id} className="flex items-center gap-3 py-3">
                  <span className="bg-primary/12 text-primary grid size-10 shrink-0 place-items-center rounded-full text-xs font-semibold uppercase">{u.name.slice(0, 2)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {u.name}
                      <Badge variant={u.role === "owner" ? "default" : "secondary"} className="capitalize">
                        {u.role}
                      </Badge>
                      {!u.active && <Badge variant="destructive">Login off</Badge>}
                    </p>
                    <p className="text-muted-foreground truncate text-xs">{u.email || "No email yet"}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setEdit(u)}>
                    Change
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {edit && <EditLogin key={edit.id} u={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function EditLogin({ u, onClose }: { u: ShopLogin; onClose: () => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState(u.email);
  const [password, setPassword] = useState("");
  const [active, setActive] = useState(u.active);
  const save = useMutation({
    mutationFn: () => adminPut(`users/${u.id}`, { email, active, ...(password ? { password } : {}) }),
    onSuccess: () => {
      toast.success(`${u.name}'s login is changed`);
      void qc.invalidateQueries({ queryKey: ["admin"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{u.name}</DialogTitle>
          <DialogDescription>They can log in with the name or the email. Any change signs them out on every device.</DialogDescription>
        </DialogHeader>
        <form
          id="login-form"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <TextField label="Email" type="email" value={email} onChange={setEmail} maxLength={120} />
          <TextField label="New password" type="password" value={password} onChange={setPassword} minLength={4} placeholder="Leave blank to keep" autoComplete="new-password" hint="At least 4 characters" />
          <Label className="flex items-center justify-between rounded-lg border p-3 text-sm font-normal">
            Can log in <Switch checked={active} onCheckedChange={setActive} />
          </Label>
          {save.isError && (
            <Alert variant="destructive">
              <AlertDescription>{errorText(save.error)}</AlertDescription>
            </Alert>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="login-form" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
