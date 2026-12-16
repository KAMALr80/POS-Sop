"use strict";
/* Kirana POS front-end. Koi library nahi. Text hamesha textContent se lagta hai (XSS safe). */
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
  } catch { throw new Error("Server se connection nahi ho raha. WiFi aur server computer check karo."); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "login") { signOut(); }
  if (!r.ok) throw new Error(d.error || "Error " + r.status);
  return d;
}
/* kisi bhi action ko chalao; galti toast mein, double click band */
const act = fn => async ev => {
  if (ev && ev.preventDefault) ev.preventDefault();
  const btn = ev && ev.submitter || (ev && ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : null);
  if (btn) btn.disabled = true;
  try { await fn(ev); } catch (e) { toast(e.message, true); }
  if (btn) btn.disabled = false;
};

function modal(title, ...kids) {
  $("#modal").replaceChildren(h("div", {}, h("div", { class: "row" }, h("h2", { class: "grow" }, title),
    h("button", { onclick: closeModal }, "Band (Esc)")), ...kids));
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
function table(heads, rows, empty = "Abhi kuch nahi hai") {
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

/* search box with suggestions; Enter = exact barcode ya pehla match */
function itemFinder(items, onPick, id) {
  let sel = 0, list = [];
  const input = h("input", { id, placeholder: "Barcode scan karo ya item ka naam likho (F2)", autocomplete: "off" });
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
      else if (/^\d{6,}$/.test(v)) { toast("Barcode " + v + " kisi item par nahi hai", true); input.select(); }
      else if (list[sel]) pick(list[sel]);
    } else if (e.key === "Escape") { box.hidden = true; }
  };
  input.onblur = () => (box.hidden = true);
  return h("div", { class: "find" }, input, box);
}

/* ---------- billing ---------- */
const newCart = () => ({ lines: [], discount: "", customer_id: "", rid: uid() });
let cart = newCart();
try { cart = JSON.parse(store.get("pos_cart")) || cart; } catch {}
const saveCart = () => store.set("pos_cart", JSON.stringify(cart));
const lineAmt = l => Math.floor((Math.round(l.qty * 1000) * Math.round(l.price * 100) + 500) / 1000) || 0;
function totals() {
  const sub = cart.lines.reduce((a, l) => a + lineAmt(l), 0);
  const disc = Math.round((+cart.discount || 0) * 100);
  return { sub, disc, total: Math.floor((sub - disc + 50) / 100) * 100 };
}

async function billPage() {
  const [items, customers, held, st] = await Promise.all([api("items"), api("customers"), api("held"), api("settings")]);
  shop = st;
  const tbody = h("div"), totalEl = h("div", { class: "total" }), subEl = h("div", { class: "mut", style: "text-align:right" });
  const custSel = h("select", { onchange: e => { cart.customer_id = e.target.value; saveCart(); showBal(); } },
    h("option", { value: "" }, "Walk-in customer"), customers.map(c => h("option", { value: c.id }, c.name + (c.phone ? " · " + c.phone : ""))));
  const balEl = h("div", { class: "mut" });
  const showBal = () => { const c = customers.find(x => x.id == custSel.value); balEl.textContent = c ? `Purana udhaar: ${money(c.balance)}` : ""; };
  custSel.value = cart.customer_id; cart.customer_id = custSel.value; showBal();
  const discIn = h("input", { type: "number", min: 0, step: "any", value: cart.discount, oninput: e => { cart.discount = e.target.value; saveCart(); sums(); } });
  const sums = () => { const t = totals(); totalEl.textContent = money(t.total); subEl.textContent = `${cart.lines.length} item · jod ${money(t.sub)}` + (t.disc ? ` · discount ${money(t.disc)}` : ""); };
  function draw() {
    tbody.replaceChildren(table(["Item", "Qty", "Rate ₹", ">Amount", ""], cart.lines.map((l, i) => {
      const amt = h("span", {}, money(lineAmt(l)));
      const edit = k => e => { l[k] = +e.target.value || 0; saveCart(); amt.textContent = money(lineAmt(l)); sums(); };
      const enter = e => { if (e.key === "Enter") $("#scan").focus(); };
      return [h("div", {}, l.name, h("div", { class: "mut" }, (l.mrp ? "MRP " + money(l.mrp) + " · " : "") + l.unit)),
        h("input", { class: "q", type: "number", min: 0, step: "any", value: l.qty, oninput: edit("qty"), onkeydown: enter, "data-q": i }),
        h("input", { class: "q", type: "number", min: 0, step: "any", value: l.price, oninput: edit("price"), onkeydown: enter }),
        amt, h("button", { class: "bad", title: "Hatao", onclick: () => { cart.lines.splice(i, 1); saveCart(); draw(); } }, "✕")];
    }), "Bill khaali hai. Scan karna shuru karo."));
    sums();
  }
  function add(it) {
    let i = cart.lines.findIndex(l => l.item_id === it.id);
    const loose = it.unit === "kg" || it.unit === "ltr" || it.unit === "mtr";
    if (i < 0) { cart.lines.push({ item_id: it.id, name: it.name, unit: it.unit, mrp: it.mrp, price: it.price / 100, qty: 1 }); i = cart.lines.length - 1; }
    else if (!loose) cart.lines[i].qty += 1;
    saveCart(); draw();
    const q = tbody.querySelector(`[data-q="${i}"]`);
    if (loose && q) { q.focus(); q.select(); } else $("#scan").focus();
  }
  function reset() { cart = newCart(); saveCart(); billPage(); }
  async function checkout() {
    if (!cart.lines.length) return toast("Pehle item daalo", true);
    const t = totals(), total = t.total / 100;
    const cust = customers.find(x => x.id == cart.customer_id);
    const pay = { cash: total, upi: 0, card: 0, credit: 0 };
    const ins = {}; const info = h("div", { class: "total", style: "font-size:22px" });
    const tender = h("input", { type: "number", min: 0, step: "any", placeholder: "Customer ne diya" });
    const qrBox = h("div", { id: "qr", style: "text-align:center" });
    const check = () => {
      for (const k in ins) pay[k] = +ins[k].value || 0;
      const left = Math.round((total - pay.cash - pay.upi - pay.card - pay.credit) * 100) / 100;
      const change = tender.value ? Math.round((+tender.value - pay.cash) * 100) / 100 : 0;
      info.textContent = left ? (left > 0 ? "Baaki " : "Zyada ") + money(Math.abs(left) * 100) : (tender.value ? "Wapas do " + money(change * 100) : "Payment pura ✓");
      drawQR(qrBox, pay.upi);
      return left;
    };
    const only = k => () => { for (const j in ins) ins[j].value = j === k ? total : 0; check(); };
    const grid = h("div", { class: "pay" }, [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"], ["credit", "Udhaar"]].flatMap(([k, label]) => {
      ins[k] = h("input", { type: "number", min: 0, step: "any", value: pay[k], oninput: check, disabled: k === "credit" && !cust });
      return [h("button", { type: "button", onclick: only(k), disabled: k === "credit" && !cust }, "Poora " + label), ins[k]];
    }));
    tender.oninput = check;
    modal("Payment " + money(t.total), h("form", { onsubmit: act(async () => {
      if (check()) throw new Error("Payment ka jod total ke barabar karo");
      const sale = await api("sale", { ...pay, lines: cart.lines, discount: cart.discount, customer_id: cart.customer_id,
        request_id: cart.rid, counter: store.get("pos_counter") || "Counter 1" });
      cart = newCart(); saveCart(); await billPage(); showReceipt(sale, true);
    }) }, grid, h("label", {}, "Cash mila (chhutta nikalne ke liye)", tender), info, qrBox,
      cust ? "" : h("p", { class: "mut" }, "Udhaar ke liye bill par customer chuno."),
      h("button", { class: "pri big", type: "submit" }, "Bill banao (Enter)")));
    check(); tender.focus();
  }
  const hold = act(async () => {
    if (!cart.lines.length) return;
    const c = customers.find(x => x.id == cart.customer_id);
    await api("held", { label: (c ? c.name : store.get("pos_counter") || "Counter 1") + " · " + money(totals().total), data: cart });
    toast("Bill hold ho gaya"); reset();
  });
  const unhold = id => act(async () => {
    if (cart.lines.length) throw new Error("Pehle chalu bill poora karo ya hold karo");
    cart = (await api("held/take", { id })).data; saveCart(); billPage();
  });
  const addCust = () => customerForm(null, id => { cart.customer_id = String(id); saveCart(); billPage(); });
  $("#main").replaceChildren(h("div", { class: "pos" },
    h("div", {}, h("div", { class: "card" }, itemFinder(items, add, "scan")), h("div", { class: "card" }, tbody),
      held.length ? h("div", { class: "card row" }, "Hold bills:", held.map(x => h("button", { onclick: unhold(x.id) }, x.label))) : ""),
    h("div", { class: "card" }, totalEl, subEl,
      h("label", {}, "Customer", custSel), balEl, h("button", { onclick: addCust }, "+ Naya customer"),
      h("label", {}, "Discount ₹ (poore bill par)", discIn),
      h("p", {}, h("button", { class: "pri big", id: "payBtn", onclick: checkout }, "Payment (F9)")),
      h("div", { class: "row" }, h("button", { onclick: hold }, "Hold (F4)"),
        h("button", { class: "bad", onclick: () => cart.lines.length && confirm("Poora bill hata dein?") && reset() }, "Clear")))));
  draw(); $("#scan").focus();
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
    h("hr"), s.discount > 0 && h("div", {}, "Discount: -" + n(s.discount)), s.roundoff !== 0 && h("div", {}, "Round off: " + n(s.roundoff)),
    h("div", { class: "tot" }, h("span", {}, "TOTAL"), h("span", {}, "₹" + n(s.total))),
    h("div", {}, [["Cash", s.cash], ["UPI", s.upi], ["Card", s.card], ["Udhaar", s.credit]].filter(x => x[1]).map(x => `${x[0]} ${n(x[1])}`).join(" · ")),
    s.customer_balance > 0 && h("div", {}, "Kul baaki udhaar: ₹" + n(s.customer_balance)),
    gst && h("div", {}, h("hr"), h("table", {}, h("tr", {}, ["GST%", "Taxable", "CGST", "SGST"].map(x => h("th", { class: "r" }, x))),
      Object.entries(rates).map(([r, [t, g]]) => h("tr", {}, [r + "%", n(t), n(g), n(g)].map(x => h("td", { class: "r" }, x)))))),
    saved > 0 && h("div", { class: "c" }, "Aapne MRP se ₹" + n(saved) + " bachaye"),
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
  modal((fresh ? "Bill ban gaya: " : "Bill ") + s.invoice_no, h("div", { class: "preview" }, receipt(s)),
    h("div", { class: "row" }, h("button", { class: "pri", id: "printBtn", onclick: () => printNow(s) }, "Print"),
      h("button", { onclick: closeModal }, "Agla bill"),
      s.returns.length ? h("span", { class: "mut" }, "Returns: " + s.returns.map(r => `${r.note_no} ${money(r.total)}`).join(", ")) : "",
      !fresh && owner() ? h("button", { class: "bad", onclick: () => returnForm(s) }, "Return / cancel") : ""));
  const p = $("#printBtn"); if (p) p.focus();
}
function returnForm(s) {
  const ins = {};
  const reason = h("input", { placeholder: "Wajah (zaroori)" });
  const mode = h("select", {}, h("option", { value: "cash" }, "Cash wapas"), h("option", { value: "upi" }, "UPI wapas"));
  const rows = s.lines.filter(l => l.qty > l.returned).map(l => {
    ins[l.id] = h("input", { class: "q", type: "number", min: 0, step: "any", value: 0 });
    return [l.name, qtyS(l.qty - l.returned) + " " + l.unit, ins[l.id]];
  });
  modal("Return: " + s.invoice_no, table(["Item", "Bacha hua", "Wapas qty"], rows, "Poora bill pehle hi wapas ho chuka hai"),
    h("p", {}, h("button", { onclick: () => s.lines.forEach(l => ins[l.id] && (ins[l.id].value = qtyS(l.qty - l.returned))) }, "Poora bill (cancel)")),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Reason", reason), h("label", {}, "Refund", mode),
      h("button", { class: "pri", onclick: act(async () => {
        const r = await api("return", { sale_id: s.id, reason: reason.value, refund_mode: mode.value,
          qty: Object.fromEntries(Object.entries(ins).map(([k, e]) => [k, e.value])) });
        modal("Credit note " + r.note_no, h("p", {}, `Return value ${money(r.total)}`),
          h("p", {}, `Cash wapas ${money(r.cash)} · UPI wapas ${money(r.upi)} · Udhaar se ghata ${money(r.credit)}`));
        render();
      }) }, "Return pakka karo")));
}

/* ---------- bills ---------- */
async function billsPage() {
  const from = h("input", { type: "date", value: today() }), to = h("input", { type: "date", value: today() });
  const q = h("input", { placeholder: "Bill no. ya customer" }), out = h("div");
  const load = act(async () => {
    const list = await api(`sales?from=${from.value}&to=${to.value}&q=${encodeURIComponent(q.value)}`);
    out.replaceChildren(table(["Bill", "Time", "Customer", "Counter / Cashier", ">Total", ">Return", ""], list.map(s => [
      s.invoice_no, s.ts.slice(0, 16), s.cust_name || "Walk-in", `${s.counter} / ${s.cashier}`, money(s.total), s.returned ? money(s.returned) : "",
      h("button", { onclick: act(async () => showReceipt(await api("sale?id=" + s.id))) }, "Kholo")])));
  });
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Purane bill"),
    h("form", { class: "row", onsubmit: load }, h("label", {}, "Se", from), h("label", {}, "Tak", to), h("label", { class: "grow" }, "Search", q), h("button", { class: "pri" }, "Dikhao")), out));
  await load();
}

/* ---------- items & stock ---------- */
const UNITS = [["pcs", "pcs (nag)"], ["kg", "kg"], ["ltr", "litre"], ["pkt", "packet"], ["dozen", "dozen"], ["mtr", "metre"]];
const CSV_HEAD = ["name", "barcode", "unit", "hsn", "gst_rate", "mrp", "price", "cost", "opening_stock", "min_stock"];
function itemForm(it, done) {
  const r = it ? { ...it, mrp: it.mrp / 100, price: it.price / 100, cost: it.cost / 100, min_stock: it.min_stock / 1000 } : { unit: "pcs", gst_rate: 0 };
  modal(it ? "Item badlo" : "Naya item", form([
    ["name", "Naam *", r.name], ["barcode", "Barcode (scan kar sakte ho)", r.barcode], ["unit", "Unit", r.unit, { options: UNITS }],
    ["hsn", "HSN code", r.hsn], ["gst_rate", "GST % (price mein shaamil)", r.gst_rate, { type: "number" }],
    ["mrp", "MRP ₹ (loose item: khaali)", r.mrp || "", { type: "number" }], ["price", "Selling price ₹ *", r.price, { type: "number" }],
    ["cost", "Kharid rate ₹ (GST ke saath)", r.cost || "", { type: "number" }],
    ...(it ? [] : [["opening_stock", "Abhi ka stock", "", { type: "number" }]]),
    ["min_stock", "Isse kam ho to alert", r.min_stock || "", { type: "number" }],
  ], "Save", async v => { await api("item", { ...v, id: it && it.id }); closeModal(); toast("Save ho gaya"); done(); }));
}
async function itemsPage() {
  const items = await api("items"), out = h("div");
  const q = h("input", { placeholder: "Naam ya barcode", oninput: () => draw() });
  const lowOnly = h("input", { type: "checkbox", onchange: () => draw() });
  const low = i => i.min_stock > 0 && i.stock <= i.min_stock || i.stock < 0;
  function draw() {
    const list = items.filter(i => (i.name + (i.barcode || "")).toLowerCase().includes(q.value.toLowerCase()) && (!lowOnly.checked || low(i)));
    const heads = ["Item", "HSN / GST", ">MRP", ">Rate", ...(owner() ? [">Kharid"] : []), ">Stock", ""];
    out.replaceChildren(table(heads, list.slice(0, 500).map(i => [
      h("div", {}, i.name, h("div", { class: "mut" }, i.barcode || "")), `${i.hsn || "-"} · ${i.gst_rate}%`, i.mrp ? money(i.mrp) : "-", money(i.price),
      ...(owner() ? [money(i.cost)] : []), h("span", { class: low(i) ? "low" : "" }, qtyS(i.stock) + " " + i.unit),
      owner() ? h("div", { class: "row" }, h("button", { onclick: () => itemForm(i, itemsPage) }, "Edit"),
        h("button", { onclick: () => stockForm(i) }, "Stock"),
        h("button", { class: "bad", onclick: act(async () => { if (confirm(i.name + " ko list se hata dein?")) { await api("item/delete", { id: i.id }); itemsPage(); } }) }, "✕")) : ""])));
  }
  function stockForm(i) {
    const hist = h("div");
    modal(`${i.name}: stock ${qtyS(i.stock)} ${i.unit}`, form([["new_stock", "Ginti karke sahi stock", Math.max(i.stock, 0) / 1000, { type: "number" }],
      ["reason", "Wajah", "", { options: [["ginti", "Physical ginti"], ["kharab/expire", "Kharab / expire"], ["toot-phoot", "Toot-phoot"], ["ghar ke liye", "Ghar ke use"]] }]],
      "Stock sahi karo", async v => { await api("stock/adjust", { ...v, item_id: i.id }); closeModal(); itemsPage(); }), h("h3", {}, "History"), hist);
    act(async () => hist.replaceChildren(table(["Time", "Kya", ">Qty", "Kisne"], (await api("stock/history?item_id=" + i.id)).map(m => [m.ts.slice(0, 16), `${m.reason} ${m.ref}`, qtyS(m.qty), m.user]))))();
  }
  const file = h("input", { type: "file", accept: ".csv", hidden: true, onchange: act(async () => {
    const rows = parseCSV(await file.files[0].text()); file.value = "";
    if (!rows.length || !("name" in rows[0])) throw new Error("CSV mein 'name' column chahiye. Pehle Export karke format dekho.");
    if (!confirm(rows.length + " item import karein? Same barcode/naam wale update honge.")) return;
    const r = await api("items/import", { rows }); toast(r.count + " item import hue"); itemsPage();
  }) });
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, `Items & stock (${items.length})`),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Search", q), h("label", {}, "Sirf kam stock", lowOnly),
      owner() && [h("button", { class: "pri", onclick: () => itemForm(null, itemsPage) }, "+ Naya item"),
        h("button", { onclick: () => file.click() }, "CSV import"), file,
        h("button", { onclick: () => csv("items.csv", [...CSV_HEAD, "current_stock"], items.map(i => [i.name, i.barcode, i.unit, i.hsn, i.gst_rate, i.mrp / 100, i.price / 100, i.cost / 100, "", i.min_stock / 1000, i.stock / 1000])) }, "CSV export")]), out));
  draw();
}

/* ---------- udhaar khata ---------- */
function customerForm(c, done) {
  modal(c ? "Customer badlo" : "Naya customer", form([["name", "Naam *", c && c.name], ["phone", "Mobile", c && c.phone],
    ["gstin", "GSTIN (agar hai)", c && c.gstin], ["address", "Pata", c && c.address],
    ...(!c && owner() ? [["opening", "Purana udhaar ₹", "", { type: "number" }]] : []),
    ...(owner() ? [["credit_limit", "Udhaar limit ₹ (0 = koi nahi)", c ? c.credit_limit / 100 : 0, { type: "number" }]] : []),
  ], "Save", async v => { const r = await api("customer", { ...v, id: c && c.id }); closeModal(); done(r.id); }));
}
const KIND = { bill: "Udhaar bill", payment: "Paisa mila", return: "Return", opening: "Purana baaki", purchase: "Maal aaya", cancel: "Cancel" };
async function partyLedger(kind, p, done) {
  const cust = kind === "customer";
  const rows = await api(`${kind}/ledger?id=${p.id}`);
  let bal = 0;
  const lines = rows.map(r => { bal += r.amount; return [r.ts.slice(0, 16), (r.kind === "payment" && !cust ? "Paisa diya" : KIND[r.kind] || r.kind) + " " + r.note + (r.mode ? ` (${r.mode})` : ""), money(r.amount), money(bal), r.user]; });
  const phone = (p.phone || "").replace(/\D/g, "");
  const msg = `Namaste ${p.name} ji, aapka baaki ${money(bal)} hai. Kripya jama karein. Dhanyavaad.`;
  modal(`${p.name}: ${cust ? "lena hai" : "dena hai"} ${money(bal)}`,
    form([["amount", cust ? "Paisa mila ₹" : "Paisa diya ₹", "", { type: "number" }],
      ["mode", "Mode", "cash", { options: cust ? [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"]] : [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"]] }],
      ["note", "Note", ""]], "Entry karo", async v => { await api(kind + "/pay", { ...v, id: p.id }); toast("Entry ho gayi"); closeModal(); done(); }),
    h("div", { class: "row" },
      cust && phone.length >= 10 && bal > 0 ? h("button", { onclick: () => window.open(`https://wa.me/91${phone.slice(-10)}?text=${encodeURIComponent(msg)}`, "_blank", "noopener") }, "WhatsApp reminder") : "",
      h("button", { onclick: () => csv(`khata-${p.name}.csv`, ["Time", "Detail", "Amount", "Balance", "User"], lines) }, "Statement CSV")),
    table(["Time", "Detail", ">Amount", ">Balance", "Kisne"], lines));
}
async function khataPage() {
  const list = (await api("customers")).sort((a, b) => b.balance - a.balance);
  const out = h("div"), q = h("input", { placeholder: "Naam ya mobile", oninput: () => draw() });
  const draw = () => out.replaceChildren(table(["Customer", "Mobile", "Aakhri entry", ">Baaki", ""],
    list.filter(c => (c.name + c.phone).toLowerCase().includes(q.value.toLowerCase())).map(c => [c.name, c.phone, (c.last || "").slice(0, 10),
      h("b", { class: c.balance > 0 ? "low" : "" }, money(c.balance)),
      h("div", { class: "row" }, h("button", { onclick: act(() => partyLedger("customer", c, khataPage)) }, "Khata / Jama"), h("button", { onclick: () => customerForm(c, khataPage) }, "Edit"))])));
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Udhaar khata · kul lena " + money(list.reduce((a, c) => a + Math.max(c.balance, 0), 0))),
    h("div", { class: "row" }, h("label", { class: "grow" }, "Search", q), h("button", { class: "pri", onclick: () => customerForm(null, khataPage) }, "+ Naya customer")), out));
  draw();
}

/* ---------- purchase & suppliers ---------- */
let pur = { supplier_id: "", bill_no: "", paid: "", mode: "cash", lines: [] };
function supplierForm(s, done) {
  modal(s ? "Supplier badlo" : "Naya supplier", form([["name", "Naam *", s && s.name], ["phone", "Mobile", s && s.phone],
    ["gstin", "GSTIN", s && s.gstin], ["address", "Pata", s && s.address], ...(s ? [] : [["opening", "Purana baaki (dena) ₹", "", { type: "number" }]])],
    "Save", async v => { const r = await api("supplier", { ...v, id: s && s.id }); closeModal(); done(r.id); }));
}
async function purchasePage() {
  const [items, sups, history] = await Promise.all([api("items"), api("suppliers"), api("purchases")]);
  const lineBox = h("div"), totalEl = h("b");
  const sum = () => (totalEl.textContent = money(pur.lines.reduce((a, l) => a + Math.round((+l.qty || 0) * (+l.cost || 0) * 100), 0)));
  const bind = (obj, key, props) => h("input", { ...props, value: obj[key], oninput: e => { obj[key] = e.target.value; sum(); } });
  const draw = () => {
    lineBox.replaceChildren(table(["Item", "Qty", "Kharid rate ₹", "MRP ₹", "Sale rate ₹", "Expiry (optional)", ""], pur.lines.map((l, i) => [
      `${l.name} (${l.unit})`, ...["qty", "cost", "mrp", "price"].map(k => bind(l, k, { type: "number", min: 0, step: "any", class: "q" })),
      bind(l, "expiry", { type: "date" }),
      h("button", { class: "bad", onclick: () => { pur.lines.splice(i, 1); draw(); } }, "✕")]), "Item search karke jodo"));
    sum();
  };
  const add = it => { pur.lines.push({ item_id: it.id, name: it.name, unit: it.unit, qty: "", cost: it.cost / 100 || "", mrp: it.mrp / 100 || "", price: it.price / 100, expiry: "" }); draw(); lineBox.querySelectorAll("tbody tr:last-child input")[0].focus(); };
  const supSel = h("select", { onchange: e => (pur.supplier_id = e.target.value) }, h("option", { value: "" }, "Supplier chuno"), sups.map(s => h("option", { value: s.id }, s.name)));
  supSel.value = pur.supplier_id;
  const mode = h("select", { onchange: e => (pur.mode = e.target.value) }, [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"]].map(([v, t]) => h("option", { value: v }, t)));
  mode.value = pur.mode;
  $("#main").replaceChildren(
    h("div", { class: "card" }, h("h2", {}, "Maal aaya (purchase entry)"),
      h("div", { class: "row" }, h("label", { class: "grow" }, "Supplier", supSel), h("button", { onclick: () => supplierForm(null, id => { pur.supplier_id = String(id); purchasePage(); }) }, "+ Supplier"),
        h("label", {}, "Supplier bill no.", bind(pur, "bill_no", {})), h("button", { onclick: () => itemForm(null, purchasePage) }, "+ Naya item")),
      h("p", {}, itemFinder(items, add, "scan")), lineBox,
      h("div", { class: "row" }, h("div", { class: "grow" }, "Total: ", totalEl), h("label", {}, "Abhi diya ₹", bind(pur, "paid", { type: "number", min: 0, step: "any" })), h("label", {}, "Mode", mode),
        h("button", { class: "pri", onclick: act(async () => { const r = await api("purchase", pur); toast("Stock chadh gaya · " + money(r.total)); pur = { supplier_id: "", bill_no: "", paid: "", mode: "cash", lines: [] }; purchasePage(); }) }, "Purchase save karo"))),
    h("div", { class: "card" }, h("h2", {}, "Suppliers"), table(["Naam", "Mobile", ">Dena hai", ""], sups.map(s => [s.name, s.phone, money(s.balance),
      h("div", { class: "row" }, h("button", { onclick: act(() => partyLedger("supplier", s, purchasePage)) }, "Khata / Payment"), h("button", { onclick: () => supplierForm(s, purchasePage) }, "Edit"))]))),
    h("div", { class: "card" }, h("h2", {}, "Purani purchase"), table(["Date", "Supplier", "Bill no.", "Items", ">Total", ">Paid", ""], history.map(p => [p.ts.slice(0, 10), p.supplier, p.bill_no,
      p.lines.map(l => `${l.name} ${qtyS(l.qty)}${l.unit}`).join(", "), money(p.total), money(p.paid),
      p.cancelled ? h("span", { class: "low" }, "Cancelled") : h("button", { class: "bad", onclick: act(async () => { if (confirm("Purchase cancel karein? Stock aur supplier khata ulta ho jayega.")) { await api("purchase/cancel", { id: p.id }); purchasePage(); } }) }, "Cancel")]))));
  draw();
}

/* ---------- reports ---------- */
async function reportPage() {
  const from = h("input", { type: "date", value: today() }), to = h("input", { type: "date", value: today() }), out = h("div");
  const load = act(async () => {
    const r = await api(`report?from=${from.value}&to=${to.value}`), s = r.sales, x = r.returns;
    const stat = (label, v, note) => h("div", {}, label, h("b", {}, v), h("span", { class: "mut" }, note || ""));
    const gstRows = r.gst.map(g => [g.gst_rate + "%", money(g.taxable), money(g.cgst), money(g.sgst), money(g.amount)]);
    const hsnRows = r.hsn.map(g => [g.hsn || "(HSN nahi)", g.unit, qtyS(g.qty), g.gst_rate + "%", money(g.taxable), money(g.cgst), money(g.sgst), money(g.amount)]);
    const n = p => (p / 100).toFixed(2);
    out.replaceChildren(
      h("div", { class: "stats" }, stat("Net sale", money(s.total - x.total), `${s.bills} bill · return ${money(x.total)}`),
        stat("Gross profit", money(r.profit), "Sale − kharid (andaazan)"), stat("Kharche", money(r.expenses)), stat("Net profit", money(r.net_profit), "Gross profit − kharche"),
        stat("Cash ka hisaab (is period)", money(r.cash_in_hand), "Opening cash alag"),
        stat("UPI aaya", money(s.upi - x.upi + (r.collected.upi || 0))), stat("Card aaya", money(s.card + (r.collected.card || 0))),
        stat("Naya udhaar", money(s.credit - x.credit), "Udhaar wasooli " + money(Object.values(r.collected).reduce((a, b) => a + b, 0))),
        stat("Purchase", money(r.purchases)), stat("Stock ki value (aaj)", money(r.stock_value)), stat("Kul lena (aaj)", money(r.receivable)), stat("Kul dena (aaj)", money(r.payable))),
      h("div", { class: "card" }, h("h3", {}, "GST summary (returns ghata kar)"), table(["Rate", ">Taxable", ">CGST", ">SGST", ">Total"], gstRows),
        h("h3", {}, "HSN summary"), table(["HSN", "Unit", ">Qty", "Rate", ">Taxable", ">CGST", ">SGST", ">Total"], hsnRows),
        h("p", { class: "row" }, h("button", { onclick: () => csv(`hsn-${r.from}-${r.to}.csv`, ["HSN", "Unit", "Qty", "GST%", "Taxable", "CGST", "SGST", "Total"], r.hsn.map(g => [g.hsn, g.unit, g.qty / 1000, g.gst_rate, n(g.taxable), n(g.cgst), n(g.sgst), n(g.amount)])) }, "HSN CSV (CA ke liye)"),
          h("button", { onclick: act(async () => { const l = await api(`sales?from=${from.value}&to=${to.value}`); csv(`sales-${r.from}-${r.to}.csv`, ["Bill", "Time", "Customer", "Total", "Return", "Cash", "UPI", "Card", "Udhaar"], l.map(v => [v.invoice_no, v.ts, v.cust_name, n(v.total), n(v.returned), n(v.cash), n(v.upi), n(v.card), n(v.credit)])); if (l.length === 500) toast("Sirf 500 bill export hue, chhota date range lo", true); }) }, "Sales CSV"))),
      h("div", { class: "card" }, h("h3", {}, "Sabse zyada bikne wale"), table(["Item", ">Qty", ">Sale", ">Profit"], r.top.map(t => [t.name, qtyS(t.qty) + " " + t.unit, money(t.amount), money(t.profit)])),
        h("h3", {}, "Cashier / counter"), table(["Cashier", "Counter", ">Bills", ">Sale", ">Cash"], r.cashiers.map(c => [c.name, c.counter, c.bills, money(c.total), money(c.cash)]))));
  });
  const preset = (label, f) => h("button", { type: "button", onclick: () => { to.value = today(); from.value = f(); load(); } }, label);
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Reports"), h("form", { class: "row", onsubmit: load }, h("label", {}, "Se", from), h("label", {}, "Tak", to),
    h("button", { class: "pri" }, "Dikhao"), preset("Aaj", today), preset("Is mahine", () => today().slice(0, 8) + "01"))), out);
  await load();
}

/* ---------- settings ---------- */
async function settingsPage() {
  const counter = h("input", { value: store.get("pos_counter") || "Counter 1", onchange: e => { store.set("pos_counter", e.target.value.trim() || null); toast("Is computer ka naam save hua"); } });
  const cards = [h("div", { class: "card" }, h("h2", {}, "Yeh computer"), h("label", {}, "Counter ka naam (har device par alag rakho)", counter))];
  if (owner()) {
    const [s, users] = await Promise.all([api("settings"), api("users")]);
    const userForm = u => modal(u ? u.name : "Naya user", form([...(u ? [] : [["name", "Naam", ""]]), ["pin", u ? "Naya PIN (khaali = purana)" : "PIN / password (4+)", "", { type: "password" }],
      ["role", "Role", u ? u.role : "cashier", { options: [["cashier", "Cashier"], ["owner", "Owner"]] }],
      ...(u ? [["active", "Status", u.active, { options: [[1, "Chalu"], [0, "Band"]] }]] : [])], "Save", async v => { await api("user", { ...v, id: u && u.id }); closeModal(); settingsPage(); }));
    cards.push(h("div", { class: "card" }, h("h2", {}, "Dukaan"), form([["shop_name", "Dukaan ka naam", s.shop_name], ["address", "Pata", s.address], ["phone", "Phone", s.phone],
      ["state", "State (jaise 27-Maharashtra)", s.state], ["scheme", "GST type", s.scheme, { options: [["regular", "Regular GST (tax invoice)"], ["composition", "Composition (bill of supply)"], ["unregistered", "GST registration nahi"]] }],
      ["gstin", "GSTIN", s.gstin], ["upi_id", "UPI ID (payment QR ke liye)", s.upi_id], ["paper", "Printer paper", s.paper, { options: [["80", "80mm thermal"], ["58", "58mm thermal"], ["A4", "A4"]] }],
      ["footer", "Bill ke neeche message", s.footer], ["block_negative_stock", "Stock khatam hone par", s.block_negative_stock, { options: [["0", "Bill banne do"], ["1", "Bill roko"]] }]],
      "Settings save", async v => { await api("settings", v); toast("Save ho gaya"); })),
      h("div", { class: "card" }, h("h2", {}, "Staff"), table(["Naam", "Role", "Status", ""], users.map(u => [u.name, u.role, u.active ? "Chalu" : "Band", h("button", { onclick: () => userForm(u) }, "Edit")])), h("p", {}, h("button", { onclick: () => userForm(null) }, "+ Naya user"))),
      h("div", { class: "card" }, h("h2", {}, "Backup"), h("p", { class: "mut" }, "Server roz ek backup data/backups mein rakhta hai. Hafte mein ek baar neeche se download karke pendrive par rakho."),
        h("button", { onclick: act(async () => { const r = await fetch("/api/backup", { headers: { Authorization: "Bearer " + token } }); if (!r.ok) throw new Error("Backup nahi bana"); download(`pos-backup-${today()}.db`, await r.blob()); }) }, "Backup download karo")));
  }
  $("#main").replaceChildren(...cards);
}

/* ---------- shell ---------- */
const PAGES = [["bill", "Billing", billPage], ["bills", "Purane bill", billsPage], ["items", "Items & stock", itemsPage], ["khata", "Udhaar khata", khataPage],
  ["purchase", "Purchase", purchasePage, true], ["report", "Reports", reportPage, true], ["settings", "Settings", settingsPage]];
/* advance.js is list mein apne page jodta hai */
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
  if (b.setup && !b.local) body = h("p", {}, "Pehli baar setup server wale computer par karo.");
  else if (b.setup) body = [h("p", { class: "mut" }, "Pehli baar: owner account banao."), form([["shop_name", "Dukaan ka naam", ""], ["scheme", "GST type", "regular", { options: [["regular", "Regular GST"], ["composition", "Composition"], ["unregistered", "GST nahi"]] }],
    ["gstin", "GSTIN", ""], ["name", "Aapka naam", ""], ["pin", "PIN / password (4+)", "", { type: "password" }]], "Shuru karo", async v => signedIn(await api("setup", v)))];
  else body = form([["name", "Naam", ""], ["pin", "PIN / password", "", { type: "password" }]], "Login", async v => signedIn(await api("login", v)));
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
