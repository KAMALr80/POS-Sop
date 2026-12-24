"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, History } from "lucide-react";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { adminGet, type AdminLog, adminPost, type Notice } from "@/lib/admin";
import { when } from "@/lib/money";
import { cn } from "@/lib/utils";

export default function ActivityPage() {
  const qc = useQueryClient();
  const notices = useQuery({ queryKey: ["admin", "notifications"], queryFn: () => adminGet<Notice[]>("notifications") });
  const logs = useQuery({ queryKey: ["admin", "logs"], queryFn: () => adminGet<AdminLog[]>("logs") });
  const read = useMutation({ mutationFn: () => adminPost("notifications/read"), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }) });
  const unread = notices.data?.some((n) => !n.read_at);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Alerts</CardTitle>
          {unread && (
            <CardAction>
              <Button variant="outline" size="sm" disabled={read.isPending} onClick={() => read.mutate()}>
                <CheckCheck /> Mark all read
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {notices.isPending ? (
            <TableSkeleton rows={3} cols={2} />
          ) : notices.isError ? (
            <ErrorState error={notices.error} retry={() => notices.refetch()} />
          ) : !notices.data.length ? (
            <EmptyState icon={Bell} title="No alerts yet" />
          ) : (
            <ul className="divide-y">
              {notices.data.map((n) => (
                <li key={n.id} className="flex gap-3 py-3">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-destructive")} aria-label={n.read_at ? undefined : "New"} />
                  <div className="min-w-0">
                    <p className="font-medium">{n.title}</p>
                    <p className="text-sm break-words">{n.body}</p>
                    <p className="text-muted-foreground text-xs">{when(n.ts, true)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>What was done here</CardTitle>
        </CardHeader>
        <CardContent>
          {logs.isPending ? (
            <TableSkeleton rows={4} cols={2} />
          ) : logs.isError ? (
            <ErrorState error={logs.error} retry={() => logs.refetch()} />
          ) : !logs.data.length ? (
            <EmptyState icon={History} title="Nothing yet" />
          ) : (
            <ul className="divide-y">
              {logs.data.map((l) => (
                <li key={l.id} className="py-3">
                  <p className="font-medium first-letter:uppercase">{l.action}</p>
                  {l.detail && <p className="text-sm break-words">{l.detail}</p>}
                  <p className="text-muted-foreground text-xs">
                    {when(l.ts, true)} · {l.admin}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
