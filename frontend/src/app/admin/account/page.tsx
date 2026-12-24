"use client";

import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ThemeChoice } from "@/components/admin/shell";
import { TextField } from "@/components/form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { adminPut, adminSession, type AdminUser, useAdmin } from "@/lib/admin";
import { errorText } from "@/lib/api";

export default function AccountPage() {
  const s = useAdmin();
  const [name, setName] = useState(s?.admin.name ?? "");
  const [email, setEmail] = useState(s?.admin.email ?? "");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [current, setCurrent] = useState("");
  const save = useMutation({
    mutationFn: () => {
      if (password !== again) throw new Error("The two new passwords do not match");
      return adminPut<{ admin: AdminUser }>("account", { name, email, current, ...(password ? { password } : {}) });
    },
    onSuccess: (r) => {
      const now = adminSession.get();
      if (now) adminSession.set({ ...now, admin: r.admin });
      setPassword("");
      setAgain("");
      setCurrent("");
      toast.success("Your account is changed. Other devices are signed out.");
    },
  });
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Email and password</CardTitle>
          <CardDescription>For this admin console only. The shop’s logins are under Shop logins.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <TextField label="Name" value={name} onChange={setName} required maxLength={40} />
            <TextField label="Email" type="email" value={email} onChange={setEmail} required autoComplete="username" />
            <TextField label="New password" type="password" value={password} onChange={setPassword} minLength={8} placeholder="Leave blank to keep" autoComplete="new-password" />
            <TextField label="New password again" type="password" value={again} onChange={setAgain} autoComplete="new-password" />
            <TextField label="Current password" type="password" value={current} onChange={setCurrent} required className="sm:col-span-2" autoComplete="current-password" hint="Needed for any change" />
            {save.isError && (
              <Alert variant="destructive" className="sm:col-span-2">
                <AlertDescription>{errorText(save.error)}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" className="sm:col-span-2 sm:justify-self-start" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />} Save
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card className="self-start">
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <ThemeChoice />
        </CardContent>
      </Card>
    </div>
  );
}
