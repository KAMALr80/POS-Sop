"use strict";
/* Dashboard, cash register and expenses, reorder and expiry, audit log, UPI QR. */

function drawQR(box, amount) {
  if (!shop.upi_id || !(amount > 0)) return box.replaceChildren();
  const url = `upi://pay?pa=${encodeURIComponent(shop.upi_id).replace("%40", "@")}&pn=${encodeURIComponent(shop.shop_name.slice(0, 50))}&am=${amount.toFixed(2)}&cu=INR`;
  const qr = qrcode(0, "M");
  qr.addData(unescape(encodeURIComponent(url))); qr.make();
  const n = qr.getModuleCount(), cell = 5, pad = 4 * cell;
  const cv = h("canvas", { width: n * cell + 2 * pad, height: n * cell + 2 * pad, "data-upi": url });
  const g = cv.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  box.replaceChildren(cv, h("div", { class: "mut" }, `UPI QR ${money(Math.round(amount * 100))}. Confirm the money arrived in your UPI app before creating the bill.`));
}

const statCard = (label, value, note) => h("div", {}, label, h("b", {}, value), h("span", { class: "mut" }, note || ""));

async function dashboardPage() {
  const d = await api("dashboard"), max = Math.max(1, ...d.days.map(x => x.total)), p = d.payments;
  const go = to => () => { page = to; render(); };
  $("#main").replaceChildren(
    h("div", { class: "stats" }, statCard("Today's sales", money(d.today), `${p.bills} bill · yesterday ${money(d.yesterday)}`),
      statCard("Cash / UPI / Card", `${money(p.cash)}`, `UPI ${money(p.upi)} · Card ${money(p.card)}`),
      statCard("Credit given today", money(p.credit), "Total to collect " + money(d.receivable)),
      statCard("To reorder", d.reorder + " items", h("button", { onclick: go("stockalert") }, "View")),
      statCard("Expiring in 30 days", d.expiring + " lots", h("button", { onclick: go("stockalert") }, "View"))),
    h("div", { class: "card" }, h("h2", {}, "Sales, last 14 days"),
      h("div", { class: "bars" }, d.days.map(x => h("div", { title: `${x.date}: ${money(x.total)}` },
        h("span", {}, x.total ? "₹" + Math.round(x.total / 100).toLocaleString("en-IN") : ""),
        h("i", { style: `height:${Math.max(0, Math.round(x.total / max * 150))}px` }), h("span", {}, x.date.slice(8)))))),
    h("div", { class: "card" }, h("h2", {}, "Open cash registers"), table(["Cashier", "Opened at"], d.open_shifts.map(s => [s.name, s.opened.slice(0, 16)]), "No register is open")));
}

const CATS = [["refreshments", "Tea & refreshments"], ["transport", "Transport"], ["electricity", "Electricity"], ["rent", "Rent"], ["salary", "Salary"], ["repair", "Repair"], ["other", "Other"]];
async function gallaPage() {
  const [s, expenses] = await Promise.all([api("shift"), api(`expenses?from=${today().slice(0, 8)}01&to=${today()}`)]);
  const cur = s.current;
  const shiftCard = cur
    ? [h("p", {}, "Opened " + cur.opened.slice(0, 16) + " with " + money(cur.cash.opening)),
      table(["Entry", ">Amount"], [["Opening", "opening"], ["Cash sales", "sales"], ["Credit collected", "udhaar"], ["Cash refunds", "returns"], ["Paid to suppliers", "supplier"], ["Expenses", "expenses"], ["Cash expected in drawer", "expected"]].map(([t, k]) => [t, money(cur.cash[k])])),
      h("h3", {}, "Close register"), form([["counted", "Counted cash ₹", "", { type: "number" }], ["note", "Note", ""]], "Close", async v => {
        const r = await api("shift/close", v);
        toast(r.difference ? `Difference ${money(r.difference)} (${r.difference > 0 ? "over" : "short"})` : "Register matches ✓", !!r.difference); gallaPage();
      })]
    : [h("p", { class: "mut" }, "At the start of the day, count the drawer and enter the cash."), form([["opening", "Opening cash ₹", "", { type: "number" }]], "Open register", async v => { await api("shift/open", v); gallaPage(); })];
  $("#main").replaceChildren(
    h("div", { class: "card" }, h("h2", {}, "My cash register"), shiftCard),
    h("div", { class: "card" }, h("h2", {}, "Record an expense"), form([["amount", "Amount ₹", "", { type: "number" }], ["category", "Category", "refreshments", { options: CATS }],
      ["mode", "Paid by", "cash", { options: [["cash", "Cash from drawer"], ["upi", "UPI"], ["bank", "Bank"]] }], ["note", "Note", ""]], "Save expense", async v => { await api("expense", v); toast("Expense saved"); gallaPage(); }),
      h("h3", {}, "This month · " + money(expenses.reduce((a, e) => a + e.amount, 0))),
      table(["Time", "Type", "Note", ">Amount", "By", ""], expenses.map(e => [e.ts.slice(0, 16), `${e.category} (${e.mode})`, e.note, money(e.amount), e.user,
        owner() ? h("button", { class: "bad", onclick: act(async () => { if (confirm("Delete this expense?")) { await api("expense/delete", { id: e.id }); gallaPage(); } }) }, "✕") : ""]))),
    h("div", { class: "card" }, h("h2", {}, "Closed registers"), table(["Cashier", "Opened", "Closed", ">Expected", ">Counted", ">Difference", "Note"], s.history.map(x => [x.user, x.opened.slice(0, 16), x.closed.slice(0, 16), money(x.expected), money(x.counted),
      h("span", { class: x.counted !== x.expected ? "low" : "" }, money(x.counted - x.expected)), x.note]))));
}

async function alertPage() {
  const [list, exp] = await Promise.all([api("reorder"), api("expiring")]);
  $("#main").replaceChildren(
    h("div", { class: "card" }, h("h2", {}, "Reorder suggestions"), h("p", { class: "mut" }, "Estimated from the last 30 days of sales. Suggests 15 days of stock."),
      table(["Item", ">Stock", ">Sold per day", ">Days left", ">Order", ">Est. cost"], list.map(r => [r.name, qtyS(r.stock) + " " + r.unit, qtyS(r.per_day), r.days_left == null ? "-" : r.days_left, h("b", {}, qtyS(r.order) + " " + r.unit), money(r.cost)]), "Nothing needs reordering"),
      list.length ? h("p", {}, h("button", { onclick: () => csv(`order-${today()}.csv`, ["Item", "Qty", "Unit"], list.filter(r => r.order).map(r => [r.name, r.order / 1000, r.unit])) }, "Order list CSV")) : ""),
    h("div", { class: "card" }, h("h2", {}, "Expiring soon (30 days)"), h("p", { class: "mut" }, "Stock is not tracked per lot: check the shelf, then mark as checked."),
      table(["Item", "Expiry", ">Received", ">Total stock now", "Supplier", ""], exp.map(e => [e.name, h("span", { class: e.expiry < today() ? "low" : "" }, e.expiry + (e.expiry < today() ? " (expired)" : "")), qtyS(e.qty) + " " + e.unit, qtyS(e.stock) + " " + e.unit, e.supplier,
        h("button", { onclick: act(async () => { await api("expiry/clear", { id: e.id }); alertPage(); }) }, "Checked")]), "No lot is close to expiry")));
}

async function auditPage() {
  const list = await api("audit");
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Audit log"), h("p", { class: "mut" }, "Returns, discounts, price and stock changes: who and when."),
    table(["Time", "By", "Action", "Detail"], list.map(a => [a.ts.slice(0, 16), a.user, a.action, a.detail]))));
}

PAGES.splice(1, 0, ["galla", "Cash register", gallaPage]);
PAGES.splice(PAGES.findIndex(p => p[0] === "report"), 0, ["dash", "Dashboard", dashboardPage, true], ["stockalert", "Reorder", alertPage, true]);
PAGES.splice(PAGES.findIndex(p => p[0] === "settings"), 0, ["audit", "Audit log", auditPage, true]);
