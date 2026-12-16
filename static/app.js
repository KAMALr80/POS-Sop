"use strict";
/* Kirana POS front-end. Text is always set through textContent (XSS safe). */
const $ = s => document.querySelector(s);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
let token = store.get("pos_token"), me = JSON.parse(store.get("pos_user") || "null"), page = "bill", shop = {};

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e[k] = v;
    else if (k === "class") e.className = v;
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
const money = p => (p < 0 ? "-" : "") + "₹" + (Math.abs(p) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyS = m => String(+(m / 1000).toFixed(3));
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
const owner = () => me && me.role === "owner";

function toast(msg, bad) {
  const t = $("#toast");
  t.textContent = msg; t.className = bad ? "bad" : ""; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), bad ? 6000 : 2500);
}
async function api(path, body) {
  let r;
  try {
    r = await fetch("/api/" + path, {
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    });
  } catch { throw new Error("Cannot reach the server. Check the WiFi and the server computer."); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "login") { signOut(); }
  if (!r.ok) throw new Error(d.error || "Error " + r.status);
  return d;
}
/* run any action: show errors as a toast, block double clicks */
const act = fn => async ev => {
  if (ev && ev.preventDefault) ev.preventDefault();
  const btn = ev && ev.submitter || (ev && ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : null);
  if (btn) btn.disabled = true;
  try { await fn(ev); } catch (e) { toast(e.message, true); }
  if (btn) btn.disabled = false;
};

function modal(title, ...kids) {
  $("#modal").replaceChildren(h("div", {}, h("div", { class: "row" }, h("h2", { class: "grow" }, title),
    h("button", { onclick: closeModal }, "Close (Esc)")), ...kids));
  $("#modal").hidden = false;
  const first = $("#modal input, #modal select"); if (first) first.focus();
}
function closeModal() { $("#modal").hidden = true; $("#modal").replaceChildren(); const s = $("#scan"); if (s) s.focus(); }

/* fields: [key, label, value, {type, options}] */
function form(fields, submitText, onSubmit) {
  const inputs = {};
  const els = fields.map(([k, label, val, o = {}]) => {
    const el = o.options
      ? h("select", {}, o.options.map(([v, t]) => h("option", { value: v }, t)))
      : h("input", { type: o.type || "text", step: "any", min: o.type === "number" ? 0 : null, autocomplete: "off" });
    el.value = val == null ? "" : val; el.name = k; inputs[k] = el;
    return h("label", {}, label, el);
  });
  return h("form", { onsubmit: act(async () => onSubmit(Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value])))) },
    h("div", { class: "form" }, els), h("button", { class: "pri", type: "submit" }, submitText));
}
function table(heads, rows, empty = "Nothing here yet") {
  if (!rows.length) return h("p", { class: "mut" }, empty);
  const right = heads.map(x => x.startsWith(">"));
  return h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, heads.map((x, i) => h("th", { class: right[i] ? "r" : "" }, x.replace(">", ""))))),
    h("tbody", {}, rows.map(r => h("tr", {}, r.map((c, i) => h("td", { class: right[i] ? "r" : "" }, c)))))));
}
function csv(name, heads, rows) {
  const cell = v => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s) && isNaN(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  download(name, new Blob(["﻿" + [heads, ...rows].map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
}
function download(name, blob) { const a = h("a", { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
function parseCSV(text) {
  const out = [[]]; let cur = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { out.at(-1).push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; out.at(-1).push(cur); cur = ""; out.push([]); }
    else cur += ch;
  }
  out.at(-1).push(cur);
  const [head, ...body] = out.filter(r => r.some(c => c.trim()));
  if (!head) return [];
  const keys = head.map(k => k.trim().toLowerCase().replace(/ /g, "_"));
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, (r[i] || "").trim()])));
}

/* search box with suggestions; Enter = exact barcode or first match */
function itemFinder(items, onPick, id) {
  let sel = 0, list = [];
  const input = h("input", { id, placeholder: "Scan a barcode or type an item name (F2)", autocomplete: "off" });
  const box = h("div", { class: "sug", hidden: true });
  const pick = it => { input.value = ""; box.hidden = true; onPick(it); };
  const draw = () => {
    box.replaceChildren(...list.map((it, i) => h("div", { class: i === sel ? "on" : "", onmousedown: e => { e.preventDefault(); pick(it); } },
      h("span", {}, it.name), h("span", { class: "mut" }, `${money(it.price)}/${it.unit} · stock ${qtyS(it.stock)}`))));
    box.hidden = !list.length;
    const on = box.querySelector(".on"); if (on) on.scrollIntoView({ block: "nearest" });
  };
  input.oninput = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean); sel = 0;
    list = words.length ? items.filter(i => words.every(w => (i.name + " " + (i.barcode || "")).toLowerCase().includes(w))).slice(0, 30) : [];
    draw();
  };
  input.onkeydown = e => {
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, list.length - 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const v = input.value.trim(); if (!v) return;
      const exact = items.find(i => i.barcode === v);
      if (exact) pick(exact);
      else if (/^\d{6,}$/.test(v)) { toast("No item has barcode " + v, true); input.select(); }
      else if (list[sel]) pick(list[sel]);
    } else if (e.key === "Escape") { box.hidden = true; }
  };
  input.onblur = () => (box.hidden = true);
  return h("div", { class: "find" }, input, box);
}

/* Same rules as best_price() in more.py. qty in units. */
function bestPrice(it, qty) {
  const d = today(); let p = it.price;
  if (it.offer_price && (it.offer_from || d) <= d && d <= (it.offer_to || d)) p = Math.min(p, it.offer_price);
  if (it.bulk_qty && it.bulk_price && Math.round(qty * 1000) >= it.bulk_qty) p = Math.min(p, it.bulk_price);
  return p;
}
/* customer-facing screen (/display) reads this from the same computer */
function publishDisplay() {
  const t = totals();
  store.set("pos_display", JSON.stringify({ shop: shop.shop_name || "", upi: shop.upi_id || "", total: t.total, discount: t.disc,
    lines: cart.lines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, price: l.price, amount: lineAmt(l) })) }));
}

/* ---------- billing ---------- */
const newCart = () => ({ lines: [], discount: "", customer_id: "", rid: uid() });
let cart = newCart();
try { cart = JSON.parse(store.get("pos_cart")) || cart; } catch {}
const saveCart = () => { store.set("pos_cart", JSON.stringify(cart)); publishDisplay(); };
const lineAmt = l => Math.floor((Math.round(l.qty * 1000) * Math.round(l.price * 100) + 500) / 1000) || 0;
function totals() {
  const sub = cart.lines.reduce((a, l) => a + lineAmt(l), 0);
  const disc = Math.round((+cart.discount || 0) * 100) + Math.round((+cart.redeem || 0) * (cart.pointValue || 0) * 100);
  return { sub, disc, total: Math.floor((sub - disc + 50) / 100) * 100 };
}

async function billPage() {
  const [items, customers, held, st] = await Promise.all([api("items"), api("customers"), api("held"), api("settings")]);
  shop = st;
  const tbody = h("div"), totalEl = h("div", { class: "total" }), subEl = h("div", { class: "mut", style: "text-align:right" });
  const custSel = h("select", { onchange: e => { cart.customer_id = e.target.value; saveCart(); showBal(); } },
    h("option", { value: "" }, "Walk-in customer"), customers.map(c => h("option", { value: c.id }, c.name + (c.phone ? " · " + c.phone : ""))));
  const balEl = h("div", { class: "mut" });
  const showBal = () => { const c = customers.find(x => x.id == custSel.value); balEl.textContent = c ? c.balance < 0 ? `Advance with shop: ${money(-c.balance)}` : `Outstanding credit: ${money(c.balance)}` : ""; };
  custSel.value = cart.customer_id; cart.customer_id = custSel.value; showBal();
  const pointsBox = h("div");
  async function loadPoints() {
    cart.points = 0; cart.pointValue = 0; pointsBox.replaceChildren();
    if (!cart.customer_id || !+shop.loyalty_per100) { cart.redeem = ""; return sums(); }
    const r = await api("loyalty?id=" + cart.customer_id);
    cart.points = r.points; cart.pointValue = r.point_value;
    pointsBox.replaceChildren(h("label", {}, `Redeem points (has ${r.points}, ₹${r.point_value} each)`,
      h("input", { type: "number", min: 0, max: r.points, value: cart.redeem || "", oninput: e => { cart.redeem = e.target.value; saveCart(); sums(); } })));
    saveCart(); sums();
  }
  custSel.addEventListener("change", () => { cart.redeem = ""; act(loadPoints)(); });
  const discIn = h("input", { type: "number", min: 0, step: "any", value: cart.discount, oninput: e => { cart.discount = e.target.value; saveCart(); sums(); } });
  const sums = () => { const t = totals(); totalEl.textContent = money(t.total); subEl.textContent = `${cart.lines.length} item(s) · subtotal ${money(t.sub)}` + (t.disc ? ` · discount ${money(t.disc)}` : ""); };
  function draw() {
    tbody.replaceChildren(table(["Item", "Qty", "Rate ₹", ">Amount", ""], cart.lines.map((l, i) => {
      const amt = h("span", {}, money(lineAmt(l)));
      const it = items.find(x => x.id === l.item_id);
      const edit = k => e => {
        l[k] = +e.target.value || 0;
        if (k === "price") l.manual = true;
        else if (it && !l.manual) { l.price = bestPrice(it, l.qty) / 100; e.target.closest("tr").querySelectorAll("input")[1].value = l.price; }
        saveCart(); amt.textContent = money(lineAmt(l)); sums();
      };
      const enter = e => { if (e.key === "Enter") $("#scan").focus(); };
      return [h("div", {}, l.name, h("div", { class: "mut" }, (l.mrp ? "MRP " + money(l.mrp) + " · " : "") + l.unit + (it && it.bulk_qty ? ` · ${qtyS(it.bulk_qty)}+ at ${money(it.bulk_price)}` : ""))),
        h("input", { class: "q", type: "number", min: 0, step: "any", value: l.qty, oninput: edit("qty"), onkeydown: enter, "data-q": i }),
        h("input", { class: "q", type: "number", min: 0, step: "any", value: l.price, oninput: edit("price"), onkeydown: enter }),
        amt, h("button", { class: "bad", title: "Remove", onclick: () => { cart.lines.splice(i, 1); saveCart(); draw(); } }, "✕")];
    }), "The bill is empty. Start scanning."));
    sums();
  }
  function add(it) {
    let i = cart.lines.findIndex(l => l.item_id === it.id);
    const loose = it.unit === "kg" || it.unit === "ltr" || it.unit === "mtr";
    if (i < 0) { cart.lines.push({ item_id: it.id, name: it.name, unit: it.unit, mrp: it.mrp, price: it.price / 100, qty: 1 }); i = cart.lines.length - 1; }
    else if (!loose) cart.lines[i].qty += 1;
    const line = cart.lines[i];
    if (!line.manual) line.price = bestPrice(it, line.qty) / 100;
    saveCart(); draw();
    const q = tbody.querySelector(`[data-q="${i}"]`);
    if (loose && q) { q.focus(); q.select(); } else $("#scan").focus();
  }
  function reset() { cart = newCart(); saveCart(); billPage(); }
  async function checkout() {
    if (!cart.lines.length) return toast("Add an item first", true);
    const t = totals(), total = t.total / 100;
    const cust = customers.find(x => x.id == cart.customer_id);
    const pay = { cash: total, upi: 0, card: 0, credit: 0 };
    const ins = {}; const info = h("div", { class: "total", style: "font-size:22px" });
    const tender = h("input", { type: "number", min: 0, step: "any", placeholder: "Amount received" });
    const qrBox = h("div", { id: "qr", style: "text-align:center" });
    const payRef = h("input", { placeholder: "Optional: transaction or slip number" });
    const check = () => {
      for (const k in ins) pay[k] = +ins[k].value || 0;
      const left = Math.round((total - pay.cash - pay.upi - pay.card - pay.credit) * 100) / 100;
      const change = tender.value ? Math.round((+tender.value - pay.cash) * 100) / 100 : 0;
      info.textContent = left ? (left > 0 ? "Remaining " : "Excess ") + money(Math.abs(left) * 100) : (tender.value ? "Change to return " + money(change * 100) : "Fully paid ✓");
      drawQR(qrBox, pay.upi);
      return left;
    };
    const only = k => () => { for (const j in ins) ins[j].value = j === k ? total : 0; check(); };
    const grid = h("div", { class: "pay" }, [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"], ["credit", "Credit"]].flatMap(([k, label]) => {
      ins[k] = h("input", { type: "number", min: 0, step: "any", value: pay[k], oninput: check, disabled: k === "credit" && !cust });
      return [h("button", { type: "button", onclick: only(k), disabled: k === "credit" && !cust }, "All " + label), ins[k]];
    }));
    tender.oninput = check;
    modal("Payment " + money(t.total), h("form", { onsubmit: act(async () => {
      if (check()) throw new Error("Payments must add up to the bill total");
      const sale = await api("sale", { ...pay, lines: cart.lines, discount: cart.discount, redeem_points: cart.redeem || 0, pay_ref: payRef.value, customer_id: cart.customer_id,
        request_id: cart.rid, counter: store.get("pos_counter") || "Counter 1" });
      cart = newCart(); saveCart(); await billPage(); showReceipt(sale, true);
    }) }, grid, h("label", {}, "Cash received (to calculate change)", tender), info, qrBox, h("label", {}, "UPI / card reference", payRef),
      cust ? "" : h("p", { class: "mut" }, "Select a customer on the bill to sell on credit."),
      h("button", { class: "pri big", type: "submit" }, "Create bill (Enter)")));
    check(); tender.focus();
  }
  const hold = act(async () => {
    if (!cart.lines.length) return;
    const c = customers.find(x => x.id == cart.customer_id);
    await api("held", { label: (c ? c.name : store.get("pos_counter") || "Counter 1") + " · " + money(totals().total), data: cart });
    toast("Bill put on hold"); reset();
  });
  const unhold = id => act(async () => {
    if (cart.lines.length) throw new Error("Finish or hold the current bill first");
    cart = (await api("held/take", { id })).data; saveCart(); billPage();
  });
  const addCust = () => customerForm(null, id => { cart.customer_id = String(id); saveCart(); billPage(); });
  $("#main").replaceChildren(h("div", { class: "pos" },
    h("div", {}, h("div", { class: "card" }, itemFinder(items, add, "scan")), h("div", { class: "card" }, tbody),
      held.length ? h("div", { class: "card row" }, "Held bills:", held.map(x => h("button", { onclick: unhold(x.id) }, x.label))) : ""),
    h("div", { class: "card" }, totalEl, subEl,
      h("label", {}, "Customer", custSel), balEl, h("button", { onclick: addCust }, "+ New customer"),
      h("label", {}, "Discount ₹ (on whole bill)", discIn), pointsBox,
      h("p", {}, h("button", { class: "pri big", id: "payBtn", onclick: checkout }, "Payment (F9)")),
      h("div", { class: "row" }, h("button", { onclick: hold }, "Hold (F4)"),
        h("button", { class: "bad", onclick: () => cart.lines.length && confirm("Clear the whole bill?") && reset() }, "Clear")))));
  draw(); $("#scan").focus(); await loadPoints();
}

/* ---------- receipt ---------- */
function receipt(s) {
  const sh = s.shop, gst = s.scheme === "regular", comp = s.scheme === "composition";
  const rates = {};
  for (const l of s.lines) { const r = (rates[l.gst_rate] ||= [0, 0]); r[0] += l.taxable; r[1] += l.cgst; }
  const n = p => (p / 100).toFixed(2);
  const saved = s.lines.reduce((a, l) => a + (l.mrp ? Math.max(0, Math.round(l.mrp * l.qty / 1000) - l.amount) : 0), 0);
  return h("div", { class: "rc w" + sh.paper },
    h("h1", {}, sh.shop_name), h("div", { class: "c" }, sh.address), sh.phone && h("div", { class: "c" }, "Ph: " + sh.phone),
    sh.gstin && s.scheme !== "unregistered" && h("div", { class: "c" }, "GSTIN: " + sh.gstin),
    h("hr"), h("div", { class: "c" }, h("b", {}, gst ? "TAX INVOICE" : comp ? "BILL OF SUPPLY" : "CASH MEMO")),
    comp && h("div", { class: "c" }, "Composition taxable person, not eligible to collect tax on supplies"),
    h("div", {}, "Bill: " + s.invoice_no), h("div", {}, "Date: " + s.ts.slice(0, 16) + " · " + s.counter),
    s.cust_name && h("div", {}, "Customer: " + s.cust_name), s.cust_gstin && h("div", {}, "Cust GSTIN: " + s.cust_gstin),
    gst && sh.state && h("div", {}, "Place of supply: " + sh.state),
    h("hr"), h("table", {}, h("tr", {}, h("th", {}, "Item / Qty × Rate"), h("th", { class: "r" }, "Amt")),
      s.lines.map(l => [h("tr", {}, h("td", { colSpan: 2 }, l.name)),
        h("tr", {}, h("td", {}, `  ${qtyS(l.qty)} ${l.unit} × ${n(l.price)}` + (gst ? ` · HSN ${l.hsn || "-"} · ${l.gst_rate}%` : "")),
          h("td", { class: "r" }, n(Math.floor((l.qty * l.price + 500) / 1000))))])),
    h("hr"), s.discount > 0 && h("div", {}, "Discount: -" + n(s.discount) + (s.points_redeemed ? ` (incl. ${s.points_redeemed} points)` : "")), s.roundoff !== 0 && h("div", {}, "Round off: " + n(s.roundoff)),
    h("div", { class: "tot" }, h("span", {}, "TOTAL"), h("span", {}, "₹" + n(s.total))),
    h("div", {}, [["Cash", s.cash], ["UPI", s.upi], ["Card", s.card], ["Credit", s.credit]].filter(x => x[1]).map(x => `${x[0]} ${n(x[1])}`).join(" · ")),
    s.customer_balance > 0 && h("div", {}, "Total outstanding: ₹" + n(s.customer_balance)),
    gst && h("div", {}, h("hr"), h("table", {}, h("tr", {}, ["GST%", "Taxable", "CGST", "SGST"].map(x => h("th", { class: "r" }, x))),
      Object.entries(rates).map(([r, [t, g]]) => h("tr", {}, [r + "%", n(t), n(g), n(g)].map(x => h("td", { class: "r" }, x)))))),
    (s.points_earned > 0 || s.points_redeemed > 0) && h("div", {}, `Points earned ${s.points_earned} · balance ${s.customer_points}`),
    saved > 0 && h("div", { class: "c" }, "You saved ₹" + n(saved) + " on MRP"),
    h("hr"), h("div", { class: "c" }, sh.footer),
    gst && h("div", { style: "text-align:right;margin-top:18px" }, "Authorised signatory"));
}
function printNow(s) {
  const paper = s.shop.paper;
  let st = $("#pagecss"); if (!st) { st = h("style", { id: "pagecss" }); document.head.append(st); }
  st.textContent = paper === "A4" ? "@page{size:A4;margin:12mm}" : `@page{size:${paper}mm auto;margin:2mm}`;
  $("#receipt").replaceChildren(receipt(s)); window.print();
}
function showReceipt(s, fresh) {
  modal((fresh ? "Bill created: " : "Bill ") + s.invoice_no, h("div", { class: "preview" }, receipt(s)),
    h("div", { class: "row" }, h("button", { class: "pri", id: "printBtn", onclick: () => printNow(s) }, "Print"),
      h("button", { onclick: closeModal }, "Next bill"),
      s.returns.length ? h("span", { class: "mut" }, "Returns: " + s.returns.map(r => `${r.note_no} ${money(r.total)}`).join(", ")) : "",
      !fresh && owner() ? h("button", { class: "bad", onclick: () => returnForm(s) }, "Return / cancel") : ""));
  const p = $("#printBtn"); if (p) p.focus();
}
function returnForm(s) {
  const ins = {};
  const reason = h("input", { placeholder: "Reason (required)" });
  const mode = h("select", {}, h("option", { value: "cash" }, "Refund in cash"), h("option", { value: "upi" }, "Refund by UPI"));
  const rows = s.lines.filter(l => l.qty > l.returned).map(l => {
    ins[l.id] = h("input", { class: "q", type: "number", min: 0, step: "any", value: 0 });
    return [l.name, qtyS(l.qty - l.returned) + " " + l.unit, ins[l.id]];
  });
  modal("Return: " + s.invoice_no, table(["Item", "Remaining", "Return qty"], rows, "This bill has already been fully returned"),
    h("p", {}, h("button", { onclick: () => s.lines.forEach(l => ins[l.id] && (ins[l.id].value = qtyS(l.qty - l.returned))) }, "Whole bill (cancel)")),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Reason", reason), h("label", {}, "Refund", mode),
      h("button", { class: "pri", onclick: act(async () => {
        const r = await api("return", { sale_id: s.id, reason: reason.value, refund_mode: mode.value,
          qty: Object.fromEntries(Object.entries(ins).map(([k, e]) => [k, e.value])) });
        modal("Credit note " + r.note_no, h("p", {}, `Return value ${money(r.total)}`),
          h("p", {}, `Cash refund ${money(r.cash)} · UPI refund ${money(r.upi)} · Reduced from credit ${money(r.credit)}`));
        render();
      }) }, "Confirm return")));
}

/* ---------- bills ---------- */
async function billsPage() {
  const from = h("input", { type: "date", value: today() }), to = h("input", { type: "date", value: today() });
  const q = h("input", { placeholder: "Bill no. or customer" }), out = h("div");
  const load = act(async () => {
    const list = await api(`sales?from=${from.value}&to=${to.value}&q=${encodeURIComponent(q.value)}`);
    out.replaceChildren(table(["Bill", "Time", "Customer", "Counter / Cashier", ">Total", ">Return", ""], list.map(s => [
      s.invoice_no, s.ts.slice(0, 16), s.cust_name || "Walk-in", `${s.counter} / ${s.cashier}`, money(s.total), s.returned ? money(s.returned) : "",
      h("button", { onclick: act(async () => showReceipt(await api("sale?id=" + s.id))) }, "Open")])));
  });
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Bills"),
    h("form", { class: "row", onsubmit: load }, h("label", {}, "From", from), h("label", {}, "To", to), h("label", { class: "grow" }, "Search", q), h("button", { class: "pri" }, "Show")), out));
  await load();
}

/* ---------- items & stock ---------- */
const UNITS = [["pcs", "pieces"], ["kg", "kg"], ["ltr", "litre"], ["pkt", "packet"], ["dozen", "dozen"], ["mtr", "metre"]];
const CSV_HEAD = ["name", "barcode", "unit", "hsn", "gst_rate", "mrp", "price", "cost", "opening_stock", "min_stock", "category", "brand", "offer_price", "offer_from", "offer_to", "bulk_qty", "bulk_price"];
function itemForm(it, done) {
  const r = it ? { ...it, mrp: it.mrp / 100, price: it.price / 100, cost: it.cost / 100, min_stock: it.min_stock / 1000,
    offer_price: it.offer_price / 100, bulk_price: it.bulk_price / 100, bulk_qty: it.bulk_qty / 1000 } : { unit: "pcs", gst_rate: 0 };
  modal(it ? "Edit item" : "New item", form([
    ["name", "Name *", r.name], ["category", "Category", r.category], ["brand", "Brand", r.brand], ["barcode", "Barcode (scan, or leave blank to generate)", r.barcode], ["unit", "Unit", r.unit, { options: UNITS }],
    ["hsn", "HSN code", r.hsn], ["gst_rate", "GST % (included in price)", r.gst_rate, { type: "number" }],
    ["mrp", "MRP ₹ (blank for loose items)", r.mrp || "", { type: "number" }], ["price", "Selling price ₹ *", r.price, { type: "number" }],
    ["cost", "Purchase rate ₹ (incl. GST)", r.cost || "", { type: "number" }],
    ...(it ? [] : [["opening_stock", "Current stock", "", { type: "number" }]]),
    ["min_stock", "Low-stock alert below", r.min_stock || "", { type: "number" }],
    ["offer_price", "Offer price ₹ (optional)", r.offer_price || "", { type: "number" }],
    ["offer_from", "Offer from", r.offer_from, { type: "date" }], ["offer_to", "Offer until", r.offer_to, { type: "date" }],
    ["bulk_qty", "Bulk quantity (e.g. 6)", r.bulk_qty || "", { type: "number" }],
    ["bulk_price", "Price each at bulk quantity ₹", r.bulk_price || "", { type: "number" }],
  ], "Save", async v => {
    const r = await api("item", { ...v, id: it && it.id }); closeModal(); toast("Saved"); await done();
    if (!it) labelPrompt([{ name: v.name, barcode: r.barcode, price: Math.round(v.price * 100), mrp: Math.round((+v.mrp || 0) * 100) }], [Math.max(1, Math.round(+v.opening_stock || 1))]);
  }));
}
async function itemsPage() {
  const items = await api("items"), out = h("div");
  const q = h("input", { placeholder: "Name or barcode", oninput: () => draw() });
  const lowOnly = h("input", { type: "checkbox", onchange: () => draw() });
  const low = i => i.min_stock > 0 && i.stock <= i.min_stock || i.stock < 0;
  function draw() {
    const list = items.filter(i => (i.name + (i.barcode || "")).toLowerCase().includes(q.value.toLowerCase()) && (!lowOnly.checked || low(i)));
    const heads = ["Item", "HSN / GST", ">MRP", ">Rate", ...(owner() ? [">Cost"] : []), ">Stock", ""];
    out.replaceChildren(table(heads, list.slice(0, 500).map(i => [
      h("div", {}, i.name, h("div", { class: "mut" }, i.barcode || "")), `${i.hsn || "-"} · ${i.gst_rate}%`, i.mrp ? money(i.mrp) : "-", money(i.price),
      ...(owner() ? [money(i.cost)] : []), h("span", { class: low(i) ? "low" : "" }, qtyS(i.stock) + " " + i.unit),
      owner() ? h("div", { class: "row" }, h("button", { onclick: () => itemForm(i, itemsPage) }, "Edit"),
        h("button", { onclick: () => stockForm(i) }, "Stock"), h("button", { onclick: () => labelPrompt([i], [1]) }, "Label"),
        h("button", { class: "bad", onclick: act(async () => { if (confirm("Remove " + i.name + " from the list?")) { await api("item/delete", { id: i.id }); itemsPage(); } }) }, "✕")) : ""])));
  }
  function stockForm(i) {
    const hist = h("div");
    modal(`${i.name}: stock ${qtyS(i.stock)} ${i.unit}`, form([["new_stock", "Actual counted stock", Math.max(i.stock, 0) / 1000, { type: "number" }],
      ["reason", "Reason", "", { options: [["count", "Physical count"], ["damaged/expired", "Damaged / expired"], ["breakage", "Breakage"], ["own use", "Own use"]] }]],
      "Correct stock", async v => { await api("stock/adjust", { ...v, item_id: i.id }); closeModal(); itemsPage(); }), h("h3", {}, "History"), hist);
    act(async () => hist.replaceChildren(table(["Time", "What", ">Qty", "By"], (await api("stock/history?item_id=" + i.id)).map(m => [m.ts.slice(0, 16), `${m.reason} ${m.ref}`, qtyS(m.qty), m.user]))))();
  }
  const file = h("input", { type: "file", accept: ".csv", hidden: true, onchange: act(async () => {
    const rows = parseCSV(await file.files[0].text()); file.value = "";
    if (!rows.length || !("name" in rows[0])) throw new Error("The CSV needs a 'name' column. Export first to see the format.");
    if (!confirm("Import " + rows.length + " items? Items with the same barcode or name will be updated.")) return;
    const r = await api("items/import", { rows }); toast(r.count + " items imported"); itemsPage();
  }) });
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, `Inventory (${items.length} items)`),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Search", q), h("label", {}, "Low stock only", lowOnly),
      owner() && [h("button", { class: "pri", onclick: () => itemForm(null, itemsPage) }, "+ New item"),
        h("button", { onclick: () => file.click() }, "CSV import"), file,
        h("button", { onclick: () => csv("items.csv", [...CSV_HEAD, "current_stock"], items.map(i => [i.name, i.barcode, i.unit, i.hsn, i.gst_rate, i.mrp / 100, i.price / 100, i.cost / 100, "", i.min_stock / 1000, i.category, i.brand, i.offer_price / 100, i.offer_from, i.offer_to, i.bulk_qty / 1000, i.bulk_price / 100, i.stock / 1000])) }, "CSV export")]), out));
  draw();
}

/* ---------- customers and credit ---------- */
function customerForm(c, done) {
  modal(c ? "Edit customer" : "New customer", form([["name", "Name *", c && c.name], ["phone", "Mobile", c && c.phone],
    ["gstin", "GSTIN (if any)", c && c.gstin], ["address", "Address", c && c.address],
    ...(!c && owner() ? [["opening", "Opening credit ₹", "", { type: "number" }]] : []),
    ...(owner() ? [["credit_limit", "Credit limit ₹ (0 = none)", c ? c.credit_limit / 100 : 0, { type: "number" }]] : []),
  ], "Save", async v => { const r = await api("customer", { ...v, id: c && c.id }); closeModal(); done(r.id); }));
}
const KIND = { bill: "Credit bill", payment: "Payment received", return: "Return", opening: "Opening balance", purchase: "Goods received", cancel: "Cancel" };
async function partyLedger(kind, p, done) {
  const cust = kind === "customer";
  const rows = await api(`${kind}/ledger?id=${p.id}`);
  let bal = 0;
  const lines = rows.map(r => { bal += r.amount; return [r.ts.slice(0, 16), (r.kind === "payment" && !cust ? "Payment made" : KIND[r.kind] || r.kind) + " " + r.note + (r.mode ? ` (${r.mode})` : ""), money(r.amount), money(bal), r.user]; });
  const phone = (p.phone || "").replace(/\D/g, "");
  const msg = `Hello ${p.name}, your outstanding balance is ${money(bal)}. Kindly pay at your convenience. Thank you.`;
  modal(`${p.name}: ${cust ? (bal < 0 ? "advance" : "to collect") : "to pay"} ${money(Math.abs(bal))}`,
    form([["amount", cust ? "Amount received ₹" : "Amount paid ₹", "", { type: "number" }],
      ["mode", "Mode", "cash", { options: cust ? [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"]] : [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"]] }],
      ["note", "Note", ""]], "Save entry", async v => { await api(kind + "/pay", { ...v, id: p.id }); toast("Entry saved"); closeModal(); done(); }),
    h("div", { class: "row" },
      cust && phone.length >= 10 && bal > 0 ? h("button", { onclick: () => window.open(`https://wa.me/91${phone.slice(-10)}?text=${encodeURIComponent(msg)}`, "_blank", "noopener") }, "WhatsApp reminder") : "",
      h("button", { onclick: () => csv(`khata-${p.name}.csv`, ["Time", "Detail", "Amount", "Balance", "User"], lines) }, "Statement CSV")),
    table(["Time", "Detail", ">Amount", ">Balance", "By"], lines));
}
async function khataPage() {
  const list = (await api("customers")).sort((a, b) => b.balance - a.balance);
  const out = h("div"), q = h("input", { placeholder: "Name or mobile", oninput: () => draw() });
  const draw = () => out.replaceChildren(table(["Customer", "Mobile", "Last entry", ">Balance", ""],
    list.filter(c => (c.name + c.phone).toLowerCase().includes(q.value.toLowerCase())).map(c => [c.name, c.phone, (c.last || "").slice(0, 10),
      h("b", { class: c.balance > 0 ? "low" : "" }, money(c.balance)),
      h("div", { class: "row" }, h("button", { onclick: act(() => partyLedger("customer", c, khataPage)) }, "Ledger / Receive"), h("button", { onclick: act(() => profileView(c)) }, "History"), h("button", { onclick: () => customerForm(c, khataPage) }, "Edit"))])));
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Customers · total to collect " + money(list.reduce((a, c) => a + Math.max(c.balance, 0), 0))),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Search", q), h("button", { class: "pri", onclick: () => customerForm(null, khataPage) }, "+ New customer")), out));
  draw();
}

/* ---------- purchase & suppliers ---------- */
let pur = { supplier_id: "", bill_no: "", paid: "", mode: "cash", lines: [] };
function supplierForm(s, done) {
  modal(s ? "Edit supplier" : "New supplier", form([["name", "Name *", s && s.name], ["phone", "Mobile", s && s.phone],
    ["gstin", "GSTIN", s && s.gstin], ["address", "Address", s && s.address], ...(s ? [] : [["opening", "Opening balance payable ₹", "", { type: "number" }]])],
    "Save", async v => { const r = await api("supplier", { ...v, id: s && s.id }); closeModal(); done(r.id); }));
}
async function purchasePage() {
  const [items, sups, history] = await Promise.all([api("items"), api("suppliers"), api("purchases")]);
  const lineBox = h("div"), totalEl = h("b");
  const sum = () => (totalEl.textContent = money(pur.lines.reduce((a, l) => a + Math.round((+l.qty || 0) * (+l.cost || 0) * 100), 0)));
  const bind = (obj, key, props) => h("input", { ...props, value: obj[key], oninput: e => { obj[key] = e.target.value; sum(); } });
  const draw = () => {
    lineBox.replaceChildren(table(["Item", "Qty", "Cost ₹", "MRP ₹", "Sale rate ₹", "Expiry (optional)", ""], pur.lines.map((l, i) => [
      `${l.name} (${l.unit})`, ...["qty", "cost", "mrp", "price"].map(k => bind(l, k, { type: "number", min: 0, step: "any", class: "q" })),
      bind(l, "expiry", { type: "date" }),
      h("button", { class: "bad", onclick: () => { pur.lines.splice(i, 1); draw(); } }, "✕")]), "Search and add items"));
    sum();
  };
  const add = it => { pur.lines.push({ item_id: it.id, name: it.name, unit: it.unit, qty: "", cost: it.cost / 100 || "", mrp: it.mrp / 100 || "", price: it.price / 100, expiry: "" }); draw(); lineBox.querySelectorAll("tbody tr:last-child input")[0].focus(); };
  const supSel = h("select", { onchange: e => (pur.supplier_id = e.target.value) }, h("option", { value: "" }, "Select supplier"), sups.map(s => h("option", { value: s.id }, s.name)));
  supSel.value = pur.supplier_id;
  const mode = h("select", { onchange: e => (pur.mode = e.target.value) }, [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"]].map(([v, t]) => h("option", { value: v }, t)));
  mode.value = pur.mode;
  $("#main").replaceChildren(
    h("div", { class: "card" }, h("h2", {}, "Goods received (purchase entry)"),
      h("div", { class: "row" }, h("label", { class: "grow" }, "Supplier", supSel), h("button", { onclick: () => supplierForm(null, id => { pur.supplier_id = String(id); purchasePage(); }) }, "+ Supplier"),
        h("label", {}, "Supplier bill no.", bind(pur, "bill_no", {})), h("button", { onclick: () => itemForm(null, purchasePage) }, "+ New item")),
      h("p", {}, itemFinder(items, add, "scan")), lineBox,
      h("div", { class: "row" }, h("div", { class: "grow" }, "Total: ", totalEl), h("label", {}, "Paid now ₹", bind(pur, "paid", { type: "number", min: 0, step: "any" })), h("label", {}, "Mode", mode),
        h("button", { class: "pri", onclick: act(async () => { const r = await api("purchase", pur); toast("Stock added · " + money(r.total));
          const got = pur.lines.map(l => ({ it: items.find(x => x.id === l.item_id), qty: Math.max(1, Math.round(+l.qty)) })).filter(x => x.it); pur = { supplier_id: "", bill_no: "", paid: "", mode: "cash", lines: [] }; await purchasePage();
          if (confirm("Print barcode labels for the received items?")) labelPrompt(got.map(x => x.it), got.map(x => x.it.unit === "pcs" || x.it.unit === "pkt" ? x.qty : 1)); }) }, "Save purchase"))),
    h("div", { class: "card" }, h("h2", {}, "Suppliers"), table(["Name", "Mobile", ">Payable", ""], sups.map(s => [s.name, s.phone, money(s.balance),
      h("div", { class: "row" }, h("button", { onclick: act(() => partyLedger("supplier", s, purchasePage)) }, "Ledger / Pay"), h("button", { onclick: () => supplierForm(s, purchasePage) }, "Edit"))]))),
    h("div", { class: "card" }, h("h2", {}, "Past purchases"), table(["Date", "Supplier", "Bill no.", "Items", ">Total", ">Paid", ""], history.map(p => [p.ts.slice(0, 10), p.supplier, p.bill_no,
      p.lines.map(l => `${l.name} ${qtyS(l.qty)}${l.unit}`).join(", "), money(p.total), money(p.paid),
      p.cancelled ? h("span", { class: "low" }, "Cancelled") : h("button", { class: "bad", onclick: act(async () => { if (confirm("Cancel this purchase? Stock and supplier ledger will be reversed.")) { await api("purchase/cancel", { id: p.id }); purchasePage(); } }) }, "Cancel")]))));
  draw();
}

/* ---------- reports ---------- */
async function reportPage() {
  const from = h("input", { type: "date", value: today() }), to = h("input", { type: "date", value: today() }), out = h("div");
  const load = act(async () => {
    const r = await api(`report?from=${from.value}&to=${to.value}`), s = r.sales, x = r.returns;
    const stat = (label, v, note) => h("div", {}, label, h("b", {}, v), h("span", { class: "mut" }, note || ""));
    const gstRows = r.gst.map(g => [g.gst_rate + "%", money(g.taxable), money(g.cgst), money(g.sgst), money(g.amount)]);
    const hsnRows = r.hsn.map(g => [g.hsn || "(no HSN)", g.unit, qtyS(g.qty), g.gst_rate + "%", money(g.taxable), money(g.cgst), money(g.sgst), money(g.amount)]);
    const n = p => (p / 100).toFixed(2);
    out.replaceChildren(
      h("div", { class: "stats" }, stat("Net sale", money(s.total - x.total), `${s.bills} bill · return ${money(x.total)}`),
        stat("Gross profit", money(r.profit), "Sales − cost (estimate)"), stat("Expenses", money(r.expenses)), stat("Net profit", money(r.net_profit), "Gross profit − expenses"),
        stat("Net cash movement", money(r.cash_in_hand), "Excludes opening cash"),
        stat("UPI received", money(s.upi - x.upi + (r.collected.upi || 0))), stat("Card received", money(s.card + (r.collected.card || 0))),
        stat("New credit", money(s.credit - x.credit), "Credit collected " + money(Object.values(r.collected).reduce((a, b) => a + b, 0))),
        stat("Purchase", money(r.purchases)), stat("Stock value (today)", money(r.stock_value)), stat("To collect (today)", money(r.receivable)), stat("To pay (today)", money(r.payable))),
      h("div", { class: "card" }, h("h3", {}, "GST summary (net of returns)"), table(["Rate", ">Taxable", ">CGST", ">SGST", ">Total"], gstRows),
        h("h3", {}, "HSN summary"), table(["HSN", "Unit", ">Qty", "Rate", ">Taxable", ">CGST", ">SGST", ">Total"], hsnRows),
        h("p", { class: "row" }, h("button", { onclick: () => csv(`hsn-${r.from}-${r.to}.csv`, ["HSN", "Unit", "Qty", "GST%", "Taxable", "CGST", "SGST", "Total"], r.hsn.map(g => [g.hsn, g.unit, g.qty / 1000, g.gst_rate, n(g.taxable), n(g.cgst), n(g.sgst), n(g.amount)])) }, "HSN CSV (for accountant)"),
          h("button", { onclick: act(async () => { const l = await api(`sales?from=${from.value}&to=${to.value}`); csv(`sales-${r.from}-${r.to}.csv`, ["Bill", "Time", "Customer", "Total", "Return", "Cash", "UPI", "Card", "Credit"], l.map(v => [v.invoice_no, v.ts, v.cust_name, n(v.total), n(v.returned), n(v.cash), n(v.upi), n(v.card), n(v.credit)])); if (l.length === 500) toast("Only 500 bills exported; use a shorter date range", true); }) }, "Sales CSV"))),
      h("div", { class: "card" }, h("h3", {}, "Top selling items"), table(["Item", ">Qty", ">Sale", ">Profit"], r.top.map(t => [t.name, qtyS(t.qty) + " " + t.unit, money(t.amount), money(t.profit)])),
        h("h3", {}, "Cashier / counter"), table(["Cashier", "Counter", ">Bills", ">Sale", ">Cash"], r.cashiers.map(c => [c.name, c.counter, c.bills, money(c.total), money(c.cash)]))));
  });
  const preset = (label, f) => h("button", { type: "button", onclick: () => { to.value = today(); from.value = f(); load(); } }, label);
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Reports"), h("form", { class: "row", onsubmit: load }, h("label", {}, "From", from), h("label", {}, "To", to),
    h("button", { class: "pri" }, "Show"), preset("Today", today), preset("This month", () => today().slice(0, 8) + "01"))), out);
  await load();
}

/* ---------- settings ---------- */
async function settingsPage() {
  const counter = h("input", { value: store.get("pos_counter") || "Counter 1", onchange: e => { store.set("pos_counter", e.target.value.trim() || null); toast("Counter name saved"); } });
  const cards = [h("div", { class: "card" }, h("h2", {}, "This computer"), h("label", {}, "Counter name (different on each device)", counter))];
  if (owner()) {
    const [s, users] = await Promise.all([api("settings"), api("users")]);
    const userForm = u => modal(u ? u.name : "New user", form([...(u ? [] : [["name", "Name", ""]]), ["pin", u ? "New PIN (blank = keep)" : "PIN / password (4+)", "", { type: "password" }],
      ["role", "Role", u ? u.role : "cashier", { options: [["cashier", "Cashier"], ["owner", "Owner"]] }],
      ...(u ? [["active", "Status", u.active, { options: [[1, "Active"], [0, "Disabled"]] }]] : [])], "Save", async v => { await api("user", { ...v, id: u && u.id }); closeModal(); settingsPage(); }));
    cards.push(h("div", { class: "card" }, h("h2", {}, "Shop"), form([["shop_name", "Shop name", s.shop_name], ["address", "Address", s.address], ["phone", "Phone", s.phone],
      ["state", "State (e.g. 27-Maharashtra)", s.state], ["scheme", "GST type", s.scheme, { options: [["regular", "Regular GST (tax invoice)"], ["composition", "Composition (bill of supply)"], ["unregistered", "Not GST registered"]] }],
      ["gstin", "GSTIN", s.gstin], ["upi_id", "UPI ID (for payment QR)", s.upi_id], ["paper", "Printer paper", s.paper, { options: [["80", "80mm thermal"], ["58", "58mm thermal"], ["A4", "A4"]] }],
      ["footer", "Receipt footer message", s.footer],
      ["loyalty_per100", "Loyalty points per ₹100 spent (0 = off)", s.loyalty_per100, { type: "number" }],
      ["point_value", "Value of 1 point ₹", s.point_value, { type: "number" }], ["block_negative_stock", "When out of stock", s.block_negative_stock, { options: [["0", "Allow billing"], ["1", "Block billing"]] }]],
      "Save settings", async v => { await api("settings", v); toast("Saved"); })),
      h("div", { class: "card" }, h("h2", {}, "Staff"), table(["Name", "Role", "Status", ""], users.map(u => [u.name, u.role, u.active ? "Active" : "Disabled", h("button", { onclick: () => userForm(u) }, "Edit")])), h("p", {}, h("button", { onclick: () => userForm(null) }, "+ New user"))),
      h("div", { class: "card" }, h("h2", {}, "Backup"), h("p", { class: "mut" }, "The server keeps a daily backup in data/backups. Once a week, download one below and keep it on a pen drive."),
        h("button", { onclick: act(async () => { const r = await fetch("/api/backup", { headers: { Authorization: "Bearer " + token } }); if (!r.ok) throw new Error("Backup failed"); download(`pos-backup-${today()}.db`, await r.blob()); }) }, "Download backup")));
  }
  $("#main").replaceChildren(...cards);
}

/* ---------- shell ---------- */
const PAGES = [["bill", "Billing", billPage], ["bills", "Bills", billsPage], ["items", "Inventory", itemsPage], ["khata", "Customers", khataPage],
  ["purchase", "Purchase", purchasePage, true], ["report", "Reports", reportPage, true], ["settings", "Settings", settingsPage]];
/* advance.js and more.js add their own pages to this list */
function render() {
  const nav = $("#top"); nav.hidden = false;
  nav.replaceChildren(h("b", {}, "Kirana POS"), ...PAGES.filter(p => !p[3] || owner()).map(p => h("button", { class: p[0] === page ? "on" : "", onclick: () => { page = p[0]; closeModal(); render(); } }, p[1])),
    h("span", { class: "sp" }), h("span", {}, `${me.name} · ${store.get("pos_counter") || "Counter 1"}`),
    h("button", { onclick: act(async () => { await api("logout", {}); signOut(); }) }, "Logout"));
  act(PAGES.find(p => p[0] === page)[2])();
}
function signOut() { token = null; me = null; page = "bill"; store.set("pos_token"); store.set("pos_user"); boot(); }
function signedIn(r) { token = r.token; me = r.user; store.set("pos_token", token); store.set("pos_user", JSON.stringify(me)); render(); }
async function boot() {
  if (token && me) return render();
  const b = await api("boot");
  $("#top").hidden = true; $("#modal").hidden = true;
  let body;
  if (b.setup && !b.local) body = h("p", {}, "Do the first-time setup on the server computer.");
  else if (b.setup) body = [h("p", { class: "mut" }, "First time: create the owner account."), form([["shop_name", "Shop name", ""], ["scheme", "GST type", "regular", { options: [["regular", "Regular GST"], ["composition", "Composition"], ["unregistered", "No GST"]] }],
    ["gstin", "GSTIN", ""], ["name", "Your name", ""], ["pin", "PIN / password (4+)", "", { type: "password" }]], "Start", async v => signedIn(await api("setup", v)))];
  else body = form([["name", "Name", ""], ["pin", "PIN / password", "", { type: "password" }]], "Login", async v => signedIn(await api("login", v)));
  $("#main").replaceChildren(h("div", { class: "card login" }, h("h2", {}, b.shop), body));
  const first = $("#main input"); if (first) first.focus();
}
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("#modal").hidden) return closeModal();
  if (!me || !$("#modal").hidden || page !== "bill") return;
  if (e.key === "F2") { e.preventDefault(); $("#scan").focus(); }
  if (e.key === "F9") { e.preventDefault(); $("#payBtn").click(); }
  if (e.key === "F4") { e.preventDefault(); [...document.querySelectorAll("button")].find(b => b.textContent.startsWith("Hold ("))?.click(); }
});
