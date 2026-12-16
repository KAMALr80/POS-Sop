"use client";

import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Search, ScrollText } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { get } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { today, when } from "@/lib/money";
import type { AuditRow } from "@/lib/types";

/** Actions that change money or stock stand out. */
const LOUD = new Set(["return", "discount", "price changed", "stock changed", "register difference", "purchase cancelled", "restore"]);

export default function AuditPage() {
  const q = useQuery({
    queryKey: ["audit"],
    queryFn: () => get<AuditRow[]>("audit"),
  });
  const [text, setText] = useState("");
  const [action, setAction] = useState("all");
  const actions = useMemo(() => [...new Set((q.data ?? []).map((a) => a.action))].sort(), [q.data]);
  const rows = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return (q.data ?? []).filter(
      (a) => (action === "all" || a.action === action) && words.every((w) => `${a.user} ${a.action} ${a.detail}`.toLowerCase().includes(w)),
    );
  }, [q.data, text, action]);

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Audit log"
        description="Returns, discounts, price and stock changes, register differences and settings: who did what, and when. The latest 300 entries."
        actions={
          <Button
            variant="outline"
            disabled={!rows.length}
            onClick={() =>
              downloadCsv(
                `audit-${today()}.csv`,
                ["Time", "By", "Action", "Detail"],
                rows.map((a) => [a.ts, a.user, a.action, a.detail]),
              )
            }
          >
            <FileSpreadsheet /> Export CSV
          </Button>
        }
      />
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-64 flex-1">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            className="pl-9"
            placeholder="Search name, item or detail"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Search the audit log"
          />
        </div>
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="w-52" aria-label="Action">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            {actions.map((a) => (
              <SelectItem key={a} value={a} className="capitalize">
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        {q.isPending ? (
          <TableSkeleton rows={8} cols={4} />
        ) : q.isError ? (
          <ErrorState error={q.error} retry={() => q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={ScrollText} title={q.data.length ? "Nothing matches the search" : "Nothing recorded yet"} />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="pl-4">Time</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead className="pr-4">Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="text-muted-foreground pl-4 whitespace-nowrap">{when(a.ts, true)}</TableCell>
                    <TableCell className="font-medium">{a.user}</TableCell>
                    <TableCell>
                      <Badge variant={LOUD.has(a.action) ? "outline" : "secondary"} className="capitalize">
                        {a.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="pr-4 whitespace-normal">{a.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
