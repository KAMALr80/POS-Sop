import { dateText } from "@/lib/money";
import type { SubscriptionInvoice } from "@/lib/types";

const n = (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The provider's invoice for a subscription payment, A4. */
export function SubscriptionInvoiceDoc({ inv }: { inv: SubscriptionInvoice }) {
  const { order: o, vendor, shop } = inv;
  const taxed = inv.gst > 0;
  return (
    <div className="print-doc">
      <h1>{taxed && vendor.gstin ? "Tax invoice" : "Invoice"}</h1>
      <p>
        <b>{vendor.name || "POS provider"}</b>
        {vendor.address && <><br />{vendor.address}</>}
        {vendor.gstin && <><br />GSTIN: {vendor.gstin}</>}
      </p>
      <h2>
        {o.invoice_no} · {dateText(o.decided_at)}
      </h2>
      <p>
        Billed to: <b>{shop.name}</b>
        {shop.address && <><br />{shop.address}</>}
        {shop.gstin && <><br />GSTIN: {shop.gstin}</>}
      </p>
      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th className="r">Amount ₹</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              Kirana POS subscription, {o.plan_name} plan, {o.period_days} days
            </td>
            <td className="r">{n(o.price)}</td>
          </tr>
          {o.credit > 0 && (
            <tr>
              <td>Less: unused days of the previous plan</td>
              <td className="r">-{n(o.credit)}</td>
            </tr>
          )}
          {o.discount > 0 && (
            <tr>
              <td>Less: coupon {o.coupon_code}</td>
              <td className="r">-{n(o.discount)}</td>
            </tr>
          )}
          {taxed && (
            <>
              <tr>
                <td>Taxable value</td>
                <td className="r">{n(inv.taxable)}</td>
              </tr>
              <tr>
                <td>GST {o.gst_bp / 100}% (included)</td>
                <td className="r">{n(inv.gst)}</td>
              </tr>
            </>
          )}
          <tr>
            <td>
              <b>Total paid</b>
            </td>
            <td className="r">
              <b>{n(o.amount)}</b>
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        Order {o.order_no}
        {o.utr && ` · Paid by UPI, UTR ${o.utr}`}
      </p>
    </div>
  );
}
