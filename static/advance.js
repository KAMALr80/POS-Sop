"use strict";
/* Advance screens: dashboard, galla & kharche, reorder & expiry, audit log, UPI QR. */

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
  box.replaceChildren(cv, h("div", { class: "mut" }, `UPI QR ${money(Math.round(amount * 100))}. Paisa aaya ya nahi, apne UPI app mein check karke hi bill banao.`));
}

const statCard = (label, value, note) => h("div", {}, label, h("b", {}, value), h("span", { class: "mut" }, note || ""));

async function dashboardPage() {
  const d = await api("dashboard"), max = Math.max(1, ...d.days.map(x => x.total)), p = d.payments;
  const go = to => () => { page = to; render(); };
  $("#main").replaceChildren(
    h("div", { class: "stats" }, statCard("Aaj ki sale", money(d.today), `${p.bills} bill · kal ${money(d.yesterday)}`),
      statCard("Cash / UPI / Card", `${money(p.cash)}`, `UPI ${money(p.upi)} · Card ${money(p.card)}`),
      statCard("Aaj ka udhaar", money(p.credit), "Kul lena " + money(d.receivable)),
      statCard("Mangana hai", d.reorder + " item", h("button", { onclick: go("stockalert") }, "Dekho")),
      statCard("Expiry 30 din mein", d.expiring + " lot", h("button", { onclick: go("stockalert") }, "Dekho"))),
    h("div", { class: "card" }, h("h2", {}, "Pichhle 14 din ki sale"),
      h("div", { class: "bars" }, d.days.map(x => h("div", { title: `${x.date}: ${money(x.total)}` },
        h("span", {}, x.total ? "₹" + Math.round(x.total / 100).toLocaleString("en-IN") : ""),
        h("i", { style: `height:${Math.max(0, Math.round(x.total / max * 150))}px` }), h("span", {}, x.date.slice(8)))))),
    h("div", { class: "card" }, h("h2", {}, "Khule galle"), table(["Cashier", "Kab khula"], d.open_shifts.map(s => [s.name, s.opened.slice(0, 16)]), "Koi galla khula nahi hai")));
}

const CATS = [["chai-paani", "Chai-paani"], ["transport", "Transport"], ["bijli", "Bijli"], ["kiraya", "Kiraya"], ["salary", "Salary"], ["repair", "Repair"], ["other", "Other"]];
async function gallaPage() {
  const [s, expenses] = await Promise.all([api("shift"), api(`expenses?from=${today().slice(0, 8)}01&to=${today()}`)]);
  const cur = s.current;
  const shiftCard = cur
    ? [h("p", {}, "Khula: " + cur.cash.opening / 100 + " ₹ se, " + cur.opened.slice(0, 16)),
      table(["Hisaab", ">Amount"], [["Opening", "opening"], ["Cash bikri", "sales"], ["Udhaar wasooli", "udhaar"], ["Cash return", "returns"], ["Supplier ko diya", "supplier"], ["Kharche", "expenses"], ["Galle mein hona chahiye", "expected"]].map(([t, k]) => [t, money(cur.cash[k])])),
      h("h3", {}, "Galla band karo"), form([["counted", "Gina hua cash ₹", "", { type: "number" }], ["note", "Note", ""]], "Band karo", async v => {
        const r = await api("shift/close", v);
        toast(r.difference ? `Farak ${money(r.difference)} (${r.difference > 0 ? "zyada" : "kam"})` : "Galla barabar ✓", !!r.difference); gallaPage();
      })]
    : [h("p", { class: "mut" }, "Din shuru karte waqt galle ka cash gin kar daalo."), form([["opening", "Opening cash ₹", "", { type: "number" }]], "Galla kholo", async v => { await api("shift/open", v); gallaPage(); })];
  $("#main").replaceChildren(
    h("div", { class: "card" }, h("h2", {}, "Mera galla"), shiftCard),
    h("div", { class: "card" }, h("h2", {}, "Kharcha likho"), form([["amount", "Amount ₹", "", { type: "number" }], ["category", "Kis cheez ka", "chai-paani", { options: CATS }],
      ["mode", "Kaise diya", "cash", { options: [["cash", "Galle se cash"], ["upi", "UPI"], ["bank", "Bank"]] }], ["note", "Note", ""]], "Kharcha save", async v => { await api("expense", v); toast("Kharcha likh liya"); gallaPage(); }),
      h("h3", {}, "Is mahine · " + money(expenses.reduce((a, e) => a + e.amount, 0))),
      table(["Time", "Type", "Note", ">Amount", "Kisne", ""], expenses.map(e => [e.ts.slice(0, 16), `${e.category} (${e.mode})`, e.note, money(e.amount), e.user,
        owner() ? h("button", { class: "bad", onclick: act(async () => { if (confirm("Yeh kharcha hata dein?")) { await api("expense/delete", { id: e.id }); gallaPage(); } }) }, "✕") : ""]))),
    h("div", { class: "card" }, h("h2", {}, "Band hue galle"), table(["Cashier", "Khula", "Band", ">Hona chahiye", ">Gina", ">Farak", "Note"], s.history.map(x => [x.user, x.opened.slice(0, 16), x.closed.slice(0, 16), money(x.expected), money(x.counted),
      h("span", { class: x.counted !== x.expected ? "low" : "" }, money(x.counted - x.expected)), x.note]))));
}

async function alertPage() {
  const [list, exp] = await Promise.all([api("reorder"), api("expiring")]);
  $("#main").replaceChildren(
    h("div", { class: "card" }, h("h2", {}, "Kya mangana hai"), h("p", { class: "mut" }, "Pichhle 30 din ki bikri se andaaza. Suggestion 15 din ke stock ka hai."),
      table(["Item", ">Stock", ">Roz bikta", ">Kitne din chalega", ">Mangao", ">Andaazan kharch"], list.map(r => [r.name, qtyS(r.stock) + " " + r.unit, qtyS(r.per_day), r.days_left == null ? "-" : r.days_left, h("b", {}, qtyS(r.order) + " " + r.unit), money(r.cost)]), "Abhi kuch mangane ki zaroorat nahi"),
      list.length ? h("p", {}, h("button", { onclick: () => csv(`order-${today()}.csv`, ["Item", "Qty", "Unit"], list.filter(r => r.order).map(r => [r.name, r.order / 1000, r.unit])) }, "Order list CSV")) : ""),
    h("div", { class: "card" }, h("h2", {}, "Expiry paas hai (30 din)"), h("p", { class: "mut" }, "Lot-wise stock track nahi hota: shelf check karke 'Dekh liya' dabao."),
      table(["Item", "Expiry", ">Aaya tha", ">Abhi kul stock", "Supplier", ""], exp.map(e => [e.name, h("span", { class: e.expiry < today() ? "low" : "" }, e.expiry + (e.expiry < today() ? " (nikal gayi)" : "")), qtyS(e.qty) + " " + e.unit, qtyS(e.stock) + " " + e.unit, e.supplier,
        h("button", { onclick: act(async () => { await api("expiry/clear", { id: e.id }); alertPage(); }) }, "Dekh liya")]), "Koi lot expiry ke paas nahi")));
}

async function auditPage() {
  const list = await api("audit");
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Audit log"), h("p", { class: "mut" }, "Return, discount, rate aur stock badlav: kisne, kab."),
    table(["Time", "Kisne", "Kya", "Detail"], list.map(a => [a.ts.slice(0, 16), a.user, a.action, a.detail]))));
}

PAGES.splice(1, 0, ["galla", "Galla", gallaPage]);
PAGES.splice(PAGES.findIndex(p => p[0] === "report"), 0, ["dash", "Dashboard", dashboardPage, true], ["stockalert", "Mangana", alertPage, true]);
PAGES.splice(PAGES.findIndex(p => p[0] === "settings"), 0, ["audit", "Audit log", auditPage, true]);
act(boot)();
