/**
 * Printed bill: tax invoice (regular GST), bill of supply (composition) or cash memo.
 * Same content as receipt() in version 1. Plain black-on-white, sized by the paper setting.
 */
import { lineAmount, qtyText } from "@/lib/money";
import type { Sale } from "@/lib/types";

const n = (p: number) => (p / 100).toFixed(2);

export function Receipt({ s }: { s: Sale }) {
  const sh = s.shop;
  const gst = s.scheme === "regular";
  const comp = s.scheme === "composition";
  const rates = new Map<number, [number, number]>();
  for (const l of s.lines) {
    const r = rates.get(l.gst_rate) ?? [0, 0];
    rates.set(l.gst_rate, [r[0] + l.taxable, r[1] + l.cgst]);
  }
  const saved = s.lines.reduce((a, l) => a + (l.mrp ? Math.max(0, lineAmount(l.qty, l.mrp) - l.amount) : 0), 0);
  const width = sh.paper === "A4" ? "100%" : sh.paper === "58" ? "54mm" : "76mm";
  const pays = (
    [
      ["Cash", s.cash],
      ["UPI", s.upi],
      ["Card", s.card],
      ["Credit", s.credit],
    ] as const
  ).filter((x) => x[1]);

  return (
    <div
      className="receipt mx-auto bg-white font-mono text-black"
      style={{ width, fontSize: sh.paper === "58" ? "10.5px" : "12px", lineHeight: 1.35 }}
    >
      <div className="text-center">
        <div className="text-[1.35em] font-bold">{sh.shop_name}</div>
        {sh.address && <div>{sh.address}</div>}
        {sh.phone && <div>Ph: {sh.phone}</div>}
        {sh.gstin && s.scheme !== "unregistered" && <div>GSTIN: {sh.gstin}</div>}
      </div>
      <hr className="my-1.5 border-dashed border-black" />
      <div className="text-center font-bold">{gst ? "TAX INVOICE" : comp ? "BILL OF SUPPLY" : "CASH MEMO"}</div>
      {comp && <div className="text-center text-[0.9em]">Composition taxable person, not eligible to collect tax on supplies</div>}
      <div>Bill: {s.invoice_no}</div>
      <div>
        Date: {s.ts.slice(0, 16)} · {s.counter}
      </div>
      {s.cust_name && <div>Customer: {s.cust_name}</div>}
      {s.cust_gstin && <div>Cust GSTIN: {s.cust_gstin}</div>}
      {gst && sh.state && <div>Place of supply: {sh.state}</div>}
      <hr className="my-1.5 border-dashed border-black" />
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className="text-left font-semibold">Item / Qty × Rate</th>
            <th className="text-right font-semibold">Amt</th>
          </tr>
        </thead>
        <tbody>
          {s.lines.map((l) => (
            <ReceiptLine key={l.id} l={l} gst={gst} />
          ))}
        </tbody>
      </table>
      <hr className="my-1.5 border-dashed border-black" />
      {s.discount > 0 && (
        <Row label={`Discount${s.points_redeemed ? ` (incl. ${s.points_redeemed} points)` : ""}`} value={`-${n(s.discount)}`} />
      )}
      {s.roundoff !== 0 && <Row label="Round off" value={n(s.roundoff)} />}
      <div className="my-1 flex justify-between text-[1.3em] font-bold">
        <span>TOTAL</span>
        <span>₹{n(s.total)}</span>
      </div>
      {pays.length > 0 && <div>{pays.map(([k, v]) => `${k} ${n(v)}`).join(" · ")}</div>}
      {s.pay_ref && <div>Ref: {s.pay_ref}</div>}
      {s.customer_balance > 0 && <div>Total outstanding: ₹{n(s.customer_balance)}</div>}
      {gst && (
        <>
          <hr className="my-1.5 border-dashed border-black" />
          <table className="w-full border-collapse text-right">
            <thead>
              <tr>
                {["GST%", "Taxable", "CGST", "SGST"].map((h) => (
                  <th key={h} className="font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...rates.entries()].map(([r, [t, g]]) => (
                <tr key={r}>
                  <td>{r}%</td>
                  <td>{n(t)}</td>
                  <td>{n(g)}</td>
                  <td>{n(g)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {(s.points_earned > 0 || s.points_redeemed > 0) && (
        <div>
          Points earned {s.points_earned} · balance {s.customer_points}
        </div>
      )}
      {saved > 0 && <div className="mt-1 text-center">You saved ₹{n(saved)} on MRP</div>}
      <hr className="my-1.5 border-dashed border-black" />
      <div className="text-center">{sh.footer}</div>
      {gst && <div className="mt-5 text-right">Authorised signatory</div>}
    </div>
  );
}

function ReceiptLine({ l, gst }: { l: Sale["lines"][number]; gst: boolean }) {
  return (
    <>
      <tr>
        <td colSpan={2}>{l.name}</td>
      </tr>
      <tr>
        <td className="pl-2">
          {qtyText(l.qty)} {l.unit} × {n(l.price)}
          {gst ? ` · HSN ${l.hsn || "-"} · ${l.gst_rate}%` : ""}
        </td>
        <td className="text-right align-top">{n(lineAmount(l.qty, l.price))}</td>
      </tr>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
