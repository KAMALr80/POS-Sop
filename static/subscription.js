"use strict";
/* Owner side: plans, pay by UPI QR, payment status, invoices, renewal banner. */
let subState = null;

function upiQr(url) {
  const qr = qrcode(0, "M");
  qr.addData(unescape(encodeURIComponent(url))); qr.make();
  const n = qr.getModuleCount(), cell = 6, pad = 4 * cell;
  const cv = h("canvas", { class: "qrc", width: n * cell + 2 * pad, height: n * cell + 2 * pad, "data-upi": url });
  const g = cv.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  return cv;
}
const sdate = s => s ? s.slice(0, 10).split("-").reverse().join("-") : "";
const pretty = d => d === 0 ? "No limit" : d.toLocaleString("en-IN");
const periodText = d => d % 365 === 0 ? `${d / 365} year` : d % 30 === 0 ? `${d / 30} months` : `${d} days`;

async function loadSub() { subState = await api("sub/status"); return subState; }

function subBanner(st) {
  const old = $("#subbar"); if (old) old.remove();
  let msg = "", cls = "";
  if (st.phase === "locked") { msg = "Your subscription has ended. Billing is paused, you can still view data and take a backup."; cls = "bad"; }
  else if (st.phase === "grace") { msg = `Subscription expired. Billing will stop in ${st.grace_days + st.days_left} day(s). Renew now.`; cls = "warn"; }
  else if (st.phase === "trial") { msg = `Free trial: ${st.days_left} day(s) left. Choose a plan to continue after the trial.`; cls = st.days_left <= 3 ? "warn" : "info"; }
  else if (st.days_left <= 7) { msg = `Your ${st.plan.name} plan ends in ${st.days_left} day(s). Renew to avoid a break.`; cls = "warn"; }
  if (st.pending && st.pending.status === "submitted") { msg = `Payment of ${money(st.pending.amount)} for ${st.pending.plan_name} is waiting for admin approval.`; cls = "info"; }
  if (st.last && st.last.status === "rejected" && !st.pending) { msg = `Payment ${st.last.order_no} was rejected: ${st.last.reason}`; cls = "bad"; }
  if (!msg) return;
  const bar = h("div", { id: "subbar", class: "subbar " + cls }, h("span", {}, msg),
    h("button", { onclick: () => { page = "subscription"; render(); } }, "Subscription"));
  $("#top").after(bar);
}
const _render = render;
render = function () {
  _render();
  loadSub().then(subBanner).catch(() => {});
};

async function subscriptionPage() {
  const [pl, st, hist] = await Promise.all([api("sub/plans"), loadSub(), api("sub/history")]);
  const names = Object.fromEntries(pl.features);
  const cur = st.plan;
  const status = h("div", { class: "card cur" }, h("div", { class: "row" },
    h("div", { class: "grow" }, h("h2", {}, `${cur.name} plan`),
      h("div", { class: "pill " + st.phase }, { trial: "Free trial", active: "Active", grace: "Expired (grace period)", locked: "Ended" }[st.phase]),
      h("p", { class: "mut" }, `Valid until ${sdate(st.expires)} (${st.days_left >= 0 ? st.days_left + " days left" : -st.days_left + " days ago"})`)),
    h("div", {}, h("div", { class: "mut" }, `Users: ${st.usage.users}/${cur.max_users || "∞"}`), h("div", { class: "mut" }, `Items: ${st.usage.items}/${cur.max_items || "∞"}`))));
  const cards = h("div", { class: "plans" }, pl.plans.map(p => {
    const here = p.code === cur.code && st.phase !== "locked";
    return h("div", { class: "plan card" + (p.popular ? " popular" : "") + (here ? " here" : "") },
      p.popular ? h("div", { class: "ribbon" }, "Most popular") : null,
      h("h3", {}, p.name), h("div", { class: "mut" }, p.tagline),
      h("div", { class: "price" }, money(p.price), h("small", {}, " / " + periodText(p.period_days))),
      h("ul", {}, pl.features.map(([k, label]) => h("li", { class: p.features.includes(k) ? "yes" : "no" }, label)),
        h("li", { class: "yes" }, `Users: ${pretty(p.max_users)}`), h("li", { class: "yes" }, `Items: ${pretty(p.max_items)}`),
        h("li", { class: "yes" }, `Counters: ${pretty(p.max_counters)}`)),
      h("button", { class: "pri big", onclick: () => choose(p, pl.pay) }, here ? "Renew" : p.price > cur.price ? "Upgrade" : "Choose"));
  }));
  const rows = hist.map(o => [sdate(o.ts), o.order_no, o.plan_name, money(o.amount), h("span", { class: "pill " + o.status }, o.status), o.utr || "",
    o.status === "approved" ? h("button", { onclick: act(() => invoiceView(o.id)) }, "Invoice") : o.status === "rejected" ? o.reason : ""]);
  $("#main").replaceChildren(status, cards, h("div", { class: "card" }, h("h3", {}, "Payment history"),
    table(["Date", "Order", "Plan", ">Amount", "Status", "UTR", ""], rows, "No payments yet")));
}

function choose(plan, pay) {
  if (!pay.upi_id && !pay.qr_image) return toast("The admin has not set up payment yet. Please contact the admin.", true);
  const coupon = h("input", { placeholder: "Coupon code (optional)", autocapitalize: "characters" });
  modal(`${plan.name} plan`, h("p", {}, `${money(plan.price)} for ${periodText(plan.period_days)}.`),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Coupon", coupon),
      h("button", { class: "pri", onclick: act(async () => { const o = await api("sub/checkout", { plan_code: plan.code, coupon: coupon.value }); payView(o); }) }, "Continue to pay")));
}

function payView(o) {
  const pay = o.pay, box = h("div", { class: "qrbox" });
  if (pay.upi_id) {
    const url = `upi://pay?pa=${encodeURIComponent(pay.upi_id).replace("%40", "@")}&pn=${encodeURIComponent((pay.payee || "POS").slice(0, 50))}&am=${(o.amount / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(o.order_no)}`;
    box.append(upiQr(url), h("div", { class: "mut" }, `UPI ID: ${pay.upi_id}`));
  } else if (pay.qr_image) box.append(h("img", { class: "qrimg", src: pay.qr_image, alt: "Payment QR" }), h("div", { class: "mut" }, "Pay the exact amount shown below."));
  const utr = h("input", { inputmode: "numeric", maxlength: 12, placeholder: "12-digit UTR / reference no." });
  const note = h("input", { placeholder: "Note for admin (optional)" });
  const lines = [["Plan", o.plan_name], ["Price", money(o.base_price)]];
  if (o.credit) lines.push(["Credit for unused days", "- " + money(o.credit)]);
  if (o.discount) lines.push([`Coupon ${o.coupon}`, "- " + money(o.discount)]);
  lines.push(["To pay", money(o.amount)]);
  modal(`Pay ${money(o.amount)}`, h("div", { class: "payg" }, box, h("div", {},
    h("table", { class: "sum" }, h("tbody", {}, lines.map(([a, b]) => h("tr", {}, h("td", {}, a), h("td", { class: "r" }, b))))),
    h("ol", { class: "steps" }, h("li", {}, "Scan the QR with any UPI app and pay the exact amount."), h("li", {}, "Enter the UTR shown after payment."),
      h("li", {}, "The admin checks the payment and switches your plan on.")),
    h("label", {}, "UTR", utr), h("label", {}, "Note", note),
    h("div", { class: "row" }, h("button", { class: "pri grow", onclick: act(async () => {
      await api("sub/pay", { id: o.id, utr: utr.value, note: note.value }); closeModal(); toast("Sent. The admin will approve it soon."); render();
    }) }, "I have paid"), h("button", { onclick: act(async () => { await api("sub/cancel", { id: o.id }); closeModal(); }) }, "Cancel")))));
}

async function invoiceView(id) {
  const r = await api("sub/invoice?id=" + id), o = r.order;
  const rcv = $("#receipt");
  rcv.replaceChildren(h("div", { class: "inv" }, h("h2", {}, "Subscription invoice"), h("div", {}, `${r.vendor.vendor_name || r.vendor.payee || "Service provider"}`),
    r.vendor.vendor_gstin && h("div", {}, "GSTIN: " + r.vendor.vendor_gstin), r.vendor.vendor_address && h("div", {}, r.vendor.vendor_address), h("hr"),
    h("div", {}, `Invoice: ${o.invoice_no}   Date: ${sdate(o.decided)}`), h("div", {}, `Billed to: ${r.shop.shop_name || ""}`), r.shop.gstin && h("div", {}, "GSTIN: " + r.shop.gstin), h("hr"),
    h("div", {}, `${o.plan_name} plan, ${periodText(o.period_days)}`), h("div", {}, `Taxable value: ${money(r.taxable)}`),
    r.gst > 0 && h("div", {}, `GST ${r.gst_rate}% (included): ${money(r.gst)}`), h("b", {}, `Total paid: ${money(o.amount)}`), h("div", {}, `UTR: ${o.utr || "-"}`)));
  document.body.classList.add("print-receipt"); window.print(); document.body.classList.remove("print-receipt");
}

PAGES.splice(PAGES.findIndex(p => p[0] === "settings"), 0, ["subscription", "Subscription", subscriptionPage, true]);
act(boot)();
