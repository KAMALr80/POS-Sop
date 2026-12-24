"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2, Printer, Receipt } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DateRange, type Range } from "@/components/date-range";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { StatTile } from "@/components/stat-tile";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { errorText, get } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";
import { dateText, money, qtyText, today } from "@/lib/money";
import { printNode } from "@/lib/print";
import { useSettings } from "@/lib/queries";
import type { Report, SaleRow, Settings, TaxRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const rupees = (p: number) => (p / 100).toFixed(2);
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
const rangeText = (r: { from: string; to: string }) => (r.from === r.to ? dateText(r.from) : `${dateText(r.from)} – ${dateText(r.to)}`);

/** The figures shown as tiles and printed: one list so screen and paper agree. */
function figures(r: Report): { label: string; value: number; note?: string; bad?: boolean }[] {
  const s = r.sales;
  const x = r.returns;
  const collected = Object.values(r.collected).reduce((a, b) => a + b, 0);
  return [
    {
      label: "Net sales",
      value: s.total - x.total,
      note: `${s.bills} bills · returns ${money(x.total)}`,
    },
    {
      label: "Gross profit",
      value: r.profit,
      note: "Sales minus cost (estimate)",
      bad: r.profit < 0,
    },
    { label: "Expenses", value: r.expenses },
    {
      label: "Net profit",
      value: r.net_profit,
      note: "Gross profit minus expenses",
      bad: r.net_profit < 0,
    },
    {
      label: "Net cash movement",
      value: r.cash_in_hand,
      note: "Excludes opening cash",
    },
    { label: "UPI received", value: s.upi - x.upi + (r.collected.upi ?? 0) },
    { label: "Card received", value: s.card + (r.collected.card ?? 0) },
    {
      label: "New credit given",
      value: s.credit - x.credit,
      note: `Credit collected ${money(collected)}`,
    },
    { label: "Purchases", value: r.purchases, note: "Goods received, at cost" },
    { label: "Stock value today", value: r.stock_value, note: "At cost" },
    { label: "To collect today", value: r.receivable, note: "From customers" },
    { label: "To pay today", value: r.payable, note: "To suppliers" },
  ];
}

// same labels as figures(), shown while the first report loads
const LOADING: ReturnType<typeof figures> = [
  "Net sales",
  "Gross profit",
  "Expenses",
  "Net profit",
  "Net cash movement",
  "UPI received",
  "Card received",
  "New credit given",
  "Purchases",
  "Stock value today",
  "To collect today",
  "To pay today",
].map((label) => ({ label, value: 0 }));

export default function ReportsPage() {
  const [range, setRange] = useState<Range>({ from: today(), to: today() });
  const settings = useSettings();
  const q = useQuery({
    queryKey: ["report", range],
    queryFn: () => get<Report>(`reports/summary?from=${range.from}&to=${range.to}`),
    placeholderData: keepPreviousData,
  });
  const r = q.data;
  const salesCsv = useMutation({
    mutationFn: () => get<SaleRow[]>(`sales?from=${range.from}&to=${range.to}`),
    onSuccess: (list) => {
      downloadCsv(
        `sales-${range.from}-${range.to}.csv`,
        ["Bill", "Time", "Customer", "Counter", "Cashier", "Total", "Returned", "Cash", "UPI", "Card", "Credit"],
        list.map((v) => [
          v.invoice_no,
          v.ts,
          v.cust_name,
          v.counter,
          v.cashier,
          rupees(v.total),
          rupees(v.returned),
          rupees(v.cash),
          rupees(v.upi),
          rupees(v.card),
          rupees(v.credit),
        ]),
      );
      if (list.length >= 500) toast.warning("Only the first 500 bills were exported; choose fewer days for the rest.");
    },
    onError: (e) => toast.error(errorText(e)),
  });

  const hsnCsv = (rep: Report) =>
    downloadCsv(
      `hsn-${rep.from}-${rep.to}.csv`,
      ["HSN", "Unit", "Qty", "GST %", "Taxable", "CGST", "SGST", "Total"],
      rep.hsn.map((g) => [g.hsn, g.unit, qtyText(g.qty), g.gst_rate, rupees(g.taxable), rupees(g.cgst), rupees(g.sgst), rupees(g.amount)]),
    );

  return (
    <div className="flex flex-col gap-5 p-4 md:p-6">
      <PageHeader
        title="Reports & GST"
        description="Sales, profit, cash and GST for any dates. Returns are taken off the day they happen."
        actions={
          <>
            <Button variant="outline" disabled={!r} onClick={() => r && hsnCsv(r)}>
              <FileSpreadsheet /> HSN CSV
            </Button>
            <Button variant="outline" disabled={salesCsv.isPending} onClick={() => salesCsv.mutate()}>
              {salesCsv.isPending ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Sales CSV
            </Button>
            <Button
              variant="outline"
              disabled={!r}
              onClick={() => r && printNode(<ReportPrint r={r} shop={settings.data} />, "@page { size: A4; margin: 12mm; }")}
            >
              <Printer /> Print
            </Button>
          </>
        }
      />
      <DateRange value={range} onChange={setRange} />

      {q.isError && !r ? (
        <Card>
          <ErrorState error={q.error} retry={() => q.refetch()} />
        </Card>
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", q.isPlaceholderData && "opacity-60")}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(r ? figures(r) : LOADING).map((f, i) => (
              <StatTile key={i} label={f.label} value={r ? money(f.value) : null} sub={r ? f.note : undefined} tone={f.bad ? "bad" : undefined} />
            ))}
          </div>

          <div className="grid gap-4 2xl:grid-cols-2">
            <ReportCard title="GST summary" description="By tax rate, net of returns" pending={q.isPending}>
              {r && (r.gst.length ? <GstTable rows={r.gst} /> : <EmptyState icon={Receipt} title="No sales in these dates" className="py-8" />)}
            </ReportCard>
            <ReportCard title="Payments by type" description="Sales, refunds, credit collected and paid out" pending={q.isPending}>
              {r && <PaymentsTable r={r} />}
            </ReportCard>
          </div>

          <ReportCard
            title="HSN summary"
            description="For GSTR-1; download the CSV for your accountant"
            pending={q.isPending}
            action={
              r && r.hsn.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={() => hsnCsv(r)}>
                  <FileSpreadsheet /> CSV
                </Button>
              ) : null
            }
          >
            {r &&
              (r.hsn.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>HSN</TableHead>
                      <TableHead>Unit</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">GST</TableHead>
                      <TableHead className="text-right">Taxable</TableHead>
                      <TableHead className="text-right">CGST</TableHead>
                      <TableHead className="text-right">SGST</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.hsn.map((g, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-mono text-xs">{g.hsn || "(no HSN)"}</TableCell>
                        <TableCell>{g.unit}</TableCell>
                        <TableCell className="tabular text-right">{qtyText(g.qty)}</TableCell>
                        <TableCell className="tabular text-right">{g.gst_rate}%</TableCell>
                        <TableCell className="tabular text-right">{money(g.taxable)}</TableCell>
                        <TableCell className="tabular text-right">{money(g.cgst)}</TableCell>
                        <TableCell className="tabular text-right">{money(g.sgst)}</TableCell>
                        <TableCell className="tabular text-right font-medium">{money(g.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <EmptyState icon={Receipt} title="No sales in these dates" className="py-8" />
              ))}
          </ReportCard>

          <div className="grid gap-4 xl:grid-cols-2">
            <ReportCard title="Top selling items" description="Top 20 by sales, net of returns" pending={q.isPending}>
              {r &&
                (r.top.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Sales</TableHead>
                        <TableHead className="text-right">Profit</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {r.top.map((t, i) => (
                        <TableRow key={i}>
                          <TableCell className="font-medium">{t.name}</TableCell>
                          <TableCell className="tabular text-muted-foreground text-right">
                            {qtyText(t.qty)} {t.unit}
                          </TableCell>
                          <TableCell className="tabular text-right">{money(t.amount)}</TableCell>
                          <TableCell className={cn("tabular text-right", t.profit < 0 && "text-destructive")}>{money(t.profit)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState title="No sales in these dates" className="py-8" />
                ))}
            </ReportCard>
            <div className="flex flex-col gap-4">
              <ReportCard title="Cashiers and counters" description="Bills each person made" pending={q.isPending}>
                {r &&
                  (r.cashiers.length ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Cashier</TableHead>
                          <TableHead>Counter</TableHead>
                          <TableHead className="text-right">Bills</TableHead>
                          <TableHead className="text-right">Sales</TableHead>
                          <TableHead className="text-right">Cash</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {r.cashiers.map((c, i) => (
                          <TableRow key={i}>
                            <TableCell className="font-medium">{c.name}</TableCell>
                            <TableCell>{c.counter}</TableCell>
                            <TableCell className="tabular text-right">{c.bills}</TableCell>
                            <TableCell className="tabular text-right">{money(c.total)}</TableCell>
                            <TableCell className="tabular text-right">{money(c.cash)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <EmptyState title="No bills in these dates" className="py-8" />
                  ))}
              </ReportCard>
              <ReportCard title="Expenses" description="By type and how they were paid" pending={q.isPending}>
                {r &&
                  (r.expense_breakdown.length ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Type</TableHead>
                          <TableHead>Paid by</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {r.expense_breakdown.map((x, i) => (
                          <TableRow key={i}>
                            <TableCell className="capitalize">{x.category}</TableCell>
                            <TableCell className="uppercase">{x.mode}</TableCell>
                            <TableCell className="tabular text-right">{money(x.amount)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter>
                        <TableRow>
                          <TableCell colSpan={2}>Total</TableCell>
                          <TableCell className="tabular text-right">{money(r.expenses)}</TableCell>
                        </TableRow>
                      </TableFooter>
                    </Table>
                  ) : (
                    <EmptyState title="No expenses in these dates" className="py-8" />
                  ))}
              </ReportCard>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportCard({
  title,
  description,
  pending,
  action,
  children,
}: {
  title: string;
  description?: string;
  pending: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="text-base">{title}</CardTitle>
          {description && <CardDescription className="mt-1">{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent className="overflow-x-auto">{pending ? <TableSkeleton rows={4} cols={4} /> : children}</CardContent>
    </Card>
  );
}

function GstTable({ rows }: { rows: TaxRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Rate</TableHead>
          <TableHead className="text-right">Taxable</TableHead>
          <TableHead className="text-right">CGST</TableHead>
          <TableHead className="text-right">SGST</TableHead>
          <TableHead className="text-right">Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((g) => (
          <TableRow key={g.gst_rate}>
            <TableCell>{g.gst_rate}%</TableCell>
            <TableCell className="tabular text-right">{money(g.taxable)}</TableCell>
            <TableCell className="tabular text-right">{money(g.cgst)}</TableCell>
            <TableCell className="tabular text-right">{money(g.sgst)}</TableCell>
            <TableCell className="tabular text-right">{money(g.amount)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="tabular text-right">{money(sum(rows, (g) => g.taxable))}</TableCell>
          <TableCell className="tabular text-right">{money(sum(rows, (g) => g.cgst))}</TableCell>
          <TableCell className="tabular text-right">{money(sum(rows, (g) => g.sgst))}</TableCell>
          <TableCell className="tabular text-right">{money(sum(rows, (g) => g.amount))}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** Money in and out by payment type for the period (the cash row matches "Net cash movement" before expenses). */
function PaymentsTable({ r }: { r: Report }) {
  const s = r.sales;
  const x = r.returns;
  const rows: [string, number, number, number, number][] = [
    ["Cash", s.cash, -x.cash, r.collected.cash ?? 0, -(r.paid_out.cash ?? 0)],
    ["UPI", s.upi, -x.upi, r.collected.upi ?? 0, -(r.paid_out.upi ?? 0)],
    ["Card", s.card, 0, r.collected.card ?? 0, 0],
    ["Bank", 0, 0, 0, -(r.paid_out.bank ?? 0)],
    ["Credit (khata)", s.credit, -x.credit, 0, 0],
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Type</TableHead>
          <TableHead className="text-right">Sales</TableHead>
          <TableHead className="text-right">Refunds</TableHead>
          <TableHead className="text-right">Credit collected</TableHead>
          <TableHead className="text-right">Paid to suppliers</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(([name, ...v]) => (
          <TableRow key={name}>
            <TableCell className="font-medium">{name}</TableCell>
            {v.map((n, i) => (
              <TableCell key={i} className={cn("tabular text-right", n === 0 && "text-muted-foreground")}>
                {n === 0 ? "–" : money(n)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Plain black-on-white A4 version of the report. */
function ReportPrint({ r, shop }: { r: Report; shop?: Settings }) {
  return (
    <div className="print-doc">
      <h1>{shop?.shop_name ?? "Shop"} · Report</h1>
      <p>
        {rangeText(r)}
        {shop?.gstin ? ` · GSTIN ${shop.gstin}` : ""} · printed {new Date().toLocaleString("en-IN")}
      </p>
      <table>
        <tbody>
          {figures(r).map((f) => (
            <tr key={f.label}>
              <td>{f.label}</td>
              <td className="r">{money(f.value)}</td>
              <td>{f.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>GST summary</h2>
      <table>
        <thead>
          <tr>
            <th>Rate</th>
            <th className="r">Taxable</th>
            <th className="r">CGST</th>
            <th className="r">SGST</th>
            <th className="r">Total</th>
          </tr>
        </thead>
        <tbody>
          {r.gst.map((g) => (
            <tr key={g.gst_rate}>
              <td>{g.gst_rate}%</td>
              <td className="r">{money(g.taxable)}</td>
              <td className="r">{money(g.cgst)}</td>
              <td className="r">{money(g.sgst)}</td>
              <td className="r">{money(g.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>HSN summary</h2>
      <table>
        <thead>
          <tr>
            <th>HSN</th>
            <th>Unit</th>
            <th className="r">Qty</th>
            <th className="r">GST</th>
            <th className="r">Taxable</th>
            <th className="r">CGST</th>
            <th className="r">SGST</th>
            <th className="r">Total</th>
          </tr>
        </thead>
        <tbody>
          {r.hsn.map((g, i) => (
            <tr key={i}>
              <td>{g.hsn || "(no HSN)"}</td>
              <td>{g.unit}</td>
              <td className="r">{qtyText(g.qty)}</td>
              <td className="r">{g.gst_rate}%</td>
              <td className="r">{money(g.taxable)}</td>
              <td className="r">{money(g.cgst)}</td>
              <td className="r">{money(g.sgst)}</td>
              <td className="r">{money(g.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Top selling items</h2>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th className="r">Qty</th>
            <th className="r">Sales</th>
            <th className="r">Profit</th>
          </tr>
        </thead>
        <tbody>
          {r.top.map((t, i) => (
            <tr key={i}>
              <td>{t.name}</td>
              <td className="r">
                {qtyText(t.qty)} {t.unit}
              </td>
              <td className="r">{money(t.amount)}</td>
              <td className="r">{money(t.profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Cashiers and counters</h2>
      <table>
        <thead>
          <tr>
            <th>Cashier</th>
            <th>Counter</th>
            <th className="r">Bills</th>
            <th className="r">Sales</th>
            <th className="r">Cash</th>
          </tr>
        </thead>
        <tbody>
          {r.cashiers.map((c, i) => (
            <tr key={i}>
              <td>{c.name}</td>
              <td>{c.counter}</td>
              <td className="r">{c.bills}</td>
              <td className="r">{money(c.total)}</td>
              <td className="r">{money(c.cash)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
