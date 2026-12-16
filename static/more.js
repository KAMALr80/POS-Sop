"use strict";
/* Barcode labels, stock take, analytics, day book, customer history. */

function barcodeSVG(code, height) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const digits = code.slice(0, 12).split("").reduce((a, d, i) => a + +d * (i % 2 ? 3 : 1), 0);
  const isEan = /^\d{13}$/.test(code) && +code[12] === (10 - digits % 10) % 10;
  try { JsBarcode(svg, code, { format: isEan ? "EAN13" : "CODE128", height, width: 2, fontSize: 16, margin: 8 }); }
  catch { return h("div", {}, code); }
  /* let CSS scale it to the label */
  svg.setAttribute("viewBox", `0 0 ${parseFloat(svg.getAttribute("width"))} ${parseFloat(svg.getAttribute("height"))}`);
  svg.removeAttribute("width"); svg.removeAttribute("height");
  return svg;
}
const LABELS = [["50x25", "Label roll 50 × 25 mm"], ["38x25", "Label roll 38 × 25 mm"], ["a4", "A4 sheet, 3 columns"]];
const label = (it, size) => h("div", { class: "label l" + size },
  h("div", { class: "lname" }, it.name), barcodeSVG(it.barcode, 45),
  h("div", { class: "lprice" }, (it.mrp ? `MRP ${money(it.mrp)}  ` : "") + `Our price ${money(it.price)}`));

function printLabels(list, copies, size) {
  const out = list.flatMap((it, i) => Array.from({ length: Math.min(500, copies[i]) }, () => label(it, size)));
  if (!out.length) return toast("Nothing to print", true);
  let st = $("#pagecss"); if (!st) { st = h("style", { id: "pagecss" }); document.head.append(st); }
  const [w, ht] = size.split("x");
  st.textContent = size === "a4" ? "@page{size:A4;margin:8mm}" : `@page{size:${w}mm ${ht}mm;margin:0}`;
  $("#receipt").replaceChildren(h("div", { class: size === "a4" ? "sheet" : "roll" }, out));
  window.print();
}
function labelPrompt(list, copies) {
  const size = h("select", { onchange: () => { store.set("pos_label", size.value); preview(); } }, LABELS.map(([v, t]) => h("option", { value: v }, t)));
  size.value = store.get("pos_label") || "50x25";
  const inputs = list.map((it, i) => h("input", { class: "q", type: "number", min: 0, max: 500, value: copies[i] }));
  const box = h("div", { class: "preview" });
  const preview = () => box.replaceChildren(label(list[0], size.value));
  modal("Print barcode labels", box, table(["Item", "Barcode", "Labels"], list.map((it, i) => [it.name, it.barcode, inputs[i]])),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Label size", size),
      h("button", { class: "pri", id: "printLabels", onclick: () => printLabels(list, inputs.map(e => Math.max(0, Math.floor(+e.value) || 0)), size.value) }, "Print")));
  preview();
}

let labelQueue = [];
async function labelsPage() {
  const items = await api("items"), box = h("div");
  const draw = () => box.replaceChildren(table(["Item", "Barcode", "Labels", ""], labelQueue.map((q, i) => [q.it.name, q.it.barcode,
    h("input", { class: "q", type: "number", min: 1, value: q.n, oninput: e => (q.n = Math.max(0, Math.floor(+e.target.value) || 0)) }),
    h("button", { class: "bad", onclick: () => { labelQueue.splice(i, 1); draw(); } }, "✕")]), "Scan or search items to add labels"));
  const add = it => { const q = labelQueue.find(x => x.it.id === it.id); if (q) q.n++; else labelQueue.push({ it, n: 1 }); draw(); };
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Barcode labels"),
    h("p", { class: "mut" }, "Every item gets its own barcode automatically. Print stickers here and put them on the packs."),
    itemFinder(items, add, "scan"), box, h("p", { class: "row" },
      h("button", { class: "pri", onclick: () => labelQueue.length ? labelPrompt(labelQueue.map(q => q.it), labelQueue.map(q => q.n)) : toast("Add an item first", true) }, "Preview and print"),
      h("button", { onclick: () => { labelQueue = items.filter(i => i.stock >= 1000).map(it => ({ it, n: it.unit === "pcs" || it.unit === "pkt" ? Math.floor(it.stock / 1000) : 1 })); draw(); } }, "All items in stock"),
      h("button", { onclick: () => { labelQueue = []; draw(); } }, "Clear list"))));
  draw();
}

async function stocktakePage() {
  const items = await api("items"), box = h("div");
  let counts = {};
  try { counts = JSON.parse(store.get("pos_count")) || {}; } catch {}
  const keep = () => store.set("pos_count", JSON.stringify(counts));
  const draw = () => box.replaceChildren(table(["Item", ">System stock", "Counted", ""], Object.keys(counts).map(id => {
    const it = items.find(x => x.id == id);
    if (!it) { delete counts[id]; return ["(removed item)", "", "", ""]; }
    return [`${it.name} (${it.unit})`, qtyS(it.stock),
      h("input", { class: "q", type: "number", min: 0, step: "any", value: counts[id], oninput: e => { counts[id] = e.target.value; keep(); } }),
      h("button", { class: "bad", onclick: () => { delete counts[id]; keep(); draw(); } }, "✕")];
  }), "Scan each pack: every scan adds 1"));
  const add = it => { counts[it.id] = (+counts[it.id] || 0) + 1; keep(); draw(); };
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Stock take (physical count)"),
    h("p", { class: "mut" }, "Only the items listed here are changed. For loose goods, type the weighed quantity. Avoid billing these items while counting."),
    itemFinder(items, add, "scan"), box, h("p", { class: "row" },
      h("button", { class: "pri", onclick: act(async () => {
        if (!confirm("Replace system stock with the counted quantities?")) return;
        const r = await api("stocktake", { counts }); toast(`${r.counted} counted, ${r.changed} corrected`); counts = {}; keep(); stocktakePage();
      }) }, "Apply count"), h("button", { onclick: () => { counts = {}; keep(); draw(); } }, "Clear"))));
  draw();
}

function rangePage(title, load) {
  const from = h("input", { type: "date", value: today().slice(0, 8) + "01" }), to = h("input", { type: "date", value: today() }), out = h("div");
  const run = act(async () => { $("#receipt").replaceChildren(); $("#pagecss")?.remove(); await load(`from=${from.value}&to=${to.value}`, out); });
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, title), h("form", { class: "row", onsubmit: run },
    h("label", {}, "From", from), h("label", {}, "To", to), h("button", { class: "pri" }, "Show"),
    h("button", { type: "button", onclick: () => { $("#receipt").replaceChildren(); $("#pagecss")?.remove(); window.print(); } }, "Print"))), out);
  return run();
}
const bar = (v, max) => h("div", { class: "meter" }, h("i", { style: `width:${Math.max(0, Math.round(v / (max || 1) * 100))}%` }));
const analyticsPage = () => rangePage("Sales analytics", async (range, out) => {
  const a = await api("analytics?" + range);
  const card = (title, t) => h("div", { class: "card" }, h("h3", {}, title), t);
  const ranked = (title, list, key, name) => { const max = Math.max(...list.map(x => x[key]), 1); return card(title, table([name, "", ">Sales", ">Profit"], list.map(x => [x.name, bar(x[key], max), money(x.amount), money(x.profit)]))); };
  const busiest = Math.max(...a.hours.map(x => x.amount), 1);
  out.replaceChildren(ranked("By category", a.categories, "amount", "Category"), ranked("By brand", a.brands, "amount", "Brand"),
    card("Busiest hours", table(["Hour", "", ">Bills", ">Sales"], a.hours.map(x => [`${x.hour}:00`, bar(x.amount, busiest), x.bills, money(x.amount)]))),
    card("Month by month (last 12, all dates)", table(["Month", ">Sales", ">Profit"], a.months.map(x => [x.month, money(x.amount), money(x.profit)]))),
    card("Top customers", table(["Customer", "Mobile", ">Bills", ">Sales"], a.customers.map(x => [x.name, x.phone, x.bills, money(x.amount)]))),
    card("Not sold in 60 days", table(["Item", ">Stock", ">Value at cost"], a.dead.map(x => [x.name, qtyS(x.stock) + " " + x.unit, money(x.value)]), "Everything in stock has sold recently")));
});
const daybookPage = () => rangePage("Payments (day book)", async (range, out) => {
  const d = await api("daybook?" + range);
  out.replaceChildren(h("div", { class: "stats" }, ["cash", "upi", "card", "bank"].map(m => statCard(m.toUpperCase() + " net", money(d.totals[m] || 0)))),
    h("div", { class: "card" }, table(["Time", "Type", "Mode", "Reference", ">Amount"], d.entries.slice(0, 1000).map(e => [e.ts.slice(0, 16), e.kind, e.mode, e.ref, money(e.amount)]), "No payments in this period"),
      h("p", {}, h("button", { onclick: () => csv(`daybook-${today()}.csv`, ["Time", "Type", "Mode", "Reference", "Amount"], d.entries.map(e => [e.ts, e.kind, e.mode, e.ref, e.amount / 100])) }, "Export CSV"))));
});

async function profileView(c) {
  const p = await api("customer/profile?id=" + c.id);
  modal(c.name, h("div", { class: "stats" }, statCard("Total spent", money(p.stats.spent)), statCard("Visits", String(p.stats.visits), p.stats.last ? "Last " + p.stats.last.slice(0, 10) : ""), statCard("Points", String(p.points))),
    h("h3", {}, "Buys most"), table(["Item", ">Qty", ">Amount"], p.top.map(t => [t.name, qtyS(t.qty) + " " + t.unit, money(t.amount)])),
    h("h3", {}, "Recent bills"), table(["Bill", "Date", ">Total", ">On credit", ""], p.bills.map(b => [b.invoice_no, b.ts.slice(0, 10), money(b.total), money(b.credit),
      h("button", { onclick: act(async () => showReceipt(await api("sale?id=" + b.id))) }, "Open")])));
}

PAGES.splice(PAGES.findIndex(p => p[0] === "khata"), 0, ["labels", "Labels", labelsPage], ["count", "Stock take", stocktakePage, true]);
PAGES.splice(PAGES.findIndex(p => p[0] === "audit"), 0, ["analytics", "Analytics", analyticsPage, true], ["daybook", "Payments", daybookPage, true]);
PAGES.splice(PAGES.findIndex(p => p[0] === "settings"), 0, ["screen", "Customer screen", async () => { window.open("/display", "pos_display", "noopener"); page = "bill"; render(); }]);
act(boot)();
