"use strict";
/* Platform admin console. Text is always set through textContent (XSS safe). */
const $ = s => document.querySelector(s);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
let token = store.get("adm_token"), me = JSON.parse(store.get("adm_user") || "null"), page = "home", lastPending = -1, poll = null;

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e[k] = v; else if (k === "class") e.className = v;
    else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
const money = p => (p < 0 ? "-" : "") + "₹" + (Math.abs(p) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sdate = s => s ? s.slice(0, 16).replace("T", " ") : "";
function toast(msg, bad) { const t = $("#toast"); t.textContent = msg; t.className = bad ? "bad" : ""; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), bad ? 6000 : 2500); }
async function api(path, body) {
  let r;
  try { r = await fetch("/api/admin/" + path, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) } }); }
  catch { throw new Error("Cannot reach the server."); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && !["login", "setup"].includes(path)) { out(); }
  if (!r.ok) throw new Error(d.error || "Error " + r.status);
  return d;
}
const act = fn => async ev => {
  if (ev && ev.preventDefault) ev.preventDefault();
  const btn = ev && ev.submitter || (ev && ev.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : null);
  if (btn) btn.disabled = true;
  try { await fn(ev); } catch (e) { toast(e.message, true); }
  if (btn) btn.disabled = false;
};
function modal(title, ...kids) {
  $("#modal").replaceChildren(h("div", {}, h("div", { class: "row" }, h("h2", { class: "grow" }, title), h("button", { onclick: closeModal }, "Close")), ...kids));
  $("#modal").hidden = false;
}
function closeModal() { $("#modal").hidden = true; $("#modal").replaceChildren(); }
function form(fields, submitText, onSubmit) {
  const inputs = {};
  const els = fields.map(([k, label, val, o = {}]) => {
    const el = o.options ? h("select", {}, o.options.map(([v, t]) => h("option", { value: v }, t))) : h("input", { type: o.type || "text", step: "any", autocomplete: o.auto || "off" });
    el.value = val == null ? "" : val; inputs[k] = el;
    return h("label", {}, label, el);
  });
  return h("form", { onsubmit: act(async () => onSubmit(Object.fromEntries(Object.entries(inputs).map(([k, e]) => [k, e.value])))) },
    h("div", { class: "form" }, els), h("button", { class: "pri", type: "submit" }, submitText));
}
function table(heads, rows, empty = "Nothing here yet") {
  if (!rows.length) return h("p", { class: "mut" }, empty);
  const right = heads.map(x => x.startsWith(">"));
  return h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map((x, i) => h("th", { class: right[i] ? "r" : "" }, x.replace(">", ""))))),
    h("tbody", {}, rows.map(r => h("tr", {}, r.map((c, i) => h("td", { class: right[i] ? "r" : "" }, c)))))));
}
const pill = s => h("span", { class: "pill " + s }, s);

/* ---------- alert: sound + browser notification ---------- */
function beep() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
    o.connect(g); g.connect(a.destination); o.frequency.value = 880; g.gain.value = .15; o.start(); setTimeout(() => { o.frequency.value = 1175; }, 180); setTimeout(() => o.stop(), 400); } catch {}
}
async function tick() {
  if (!token) return;
  try {
    const o = await api("overview"), n = o.pending.length;
    if (lastPending >= 0 && n > lastPending) {
      beep(); toast(`New payment to verify (${n} waiting)`);
      try { if (Notification.permission === "granted") new Notification("POS: payment to verify", { body: `${o.shop} paid. Please check and approve.` }); } catch {}
    }
    lastPending = n; document.title = n ? `(${n}) POS Admin` : "POS Admin";
    const b = $("#pbadge"); if (b) { b.textContent = n; b.hidden = !n; }
  } catch {}
}

/* ---------- shell ---------- */
const PAGES = [["home", "Home", home], ["pay", "Payments", payments], ["plans", "Plans", plans], ["coupons", "Coupons", coupons],
  ["settings", "Payment setup", paySetup], ["shop", "Shop & users", shop], ["log", "Activity", activity], ["me", "My account", account]];
function render() {
  const nav = $("#top"); nav.hidden = false;
  nav.replaceChildren(h("b", {}, "Admin"), ...PAGES.map(p => h("button", { class: p[0] === page ? "on" : "", onclick: () => { page = p[0]; closeModal(); render(); } }, p[1],
    p[0] === "pay" && h("span", { class: "badge", id: "pbadge", hidden: true }))),
    h("span", { class: "sp" }), h("span", {}, me.name), h("button", { onclick: act(async () => { await api("logout", {}); out(); }) }, "Logout"));
  act(PAGES.find(p => p[0] === page)[2])(); tick();
  clearInterval(poll); poll = setInterval(tick, 12000);
}
function out() { token = null; me = null; page = "home"; lastPending = -1; clearInterval(poll); store.set("adm_token"); store.set("adm_user"); boot(); }
function signedIn(r) { token = r.token; me = r.admin; store.set("adm_token", token); store.set("adm_user", JSON.stringify(me)); try { Notification.requestPermission(); } catch {} render(); }
async function boot() {
  if (token && me) return render();
  const b = await api("boot");
  $("#top").hidden = true; closeModal();
  let body;
  if (b.setup && !b.local) body = h("p", {}, "Create the admin account on the server computer first.");
  else if (b.setup) body = [h("p", { class: "mut" }, "First time: create the admin account (min 8 character password)."),
    form([["name", "Name", ""], ["email", "Email", "", { type: "email", auto: "username" }], ["password", "Password", "", { type: "password", auto: "new-password" }]], "Create admin", async v => signedIn(await api("setup", v)))];
  else body = form([["email", "Email", "", { type: "email", auto: "username" }], ["password", "Password", "", { type: "password", auto: "current-password" }]], "Sign in", async v => signedIn(await api("login", v)));
  $("#main").replaceChildren(h("div", { class: "card login" }, h("h2", {}, "POS Admin"), body));
}

/* ---------- pages ---------- */
async function home() {
  const o = await api("overview"), st = o.state;
  const kp = (a, b) => h("div", { class: "kpi" }, h("b", {}, a), h("span", {}, b));
  $("#main").replaceChildren(
    h("div", { class: "kpis" }, kp(o.shop, "Shop"), kp(`${st.plan.name} · ${st.phase}`, `Valid until ${st.expires.slice(0, 10)} (${st.days_left} days)`),
      kp(money(o.revenue_month), "Revenue this month"), kp(money(o.revenue_total), "Revenue total"), kp(String(o.pending.length), "Payments to verify")),
    o.pending.length ? h("div", { class: "card alert" }, h("h3", {}, "Payments waiting for you"), pendingTable(o.pending, o.shop)) : h("div", { class: "card" }, h("p", { class: "mut" }, "No payments waiting.")),
    h("div", { class: "two" }, h("div", { class: "card" }, h("h3", {}, "By month"), table(["Month", ">Orders", ">Amount"], o.by_month.map(r => [r.month, r.orders, money(r.amount)]))),
      h("div", { class: "card" }, h("h3", {}, "By plan"), table(["Plan", ">Orders", ">Amount"], o.by_plan.map(r => [r.name, r.orders, money(r.amount)])))),
    h("div", { class: "card" }, h("h3", {}, "Manual control"), manual(st)));
}
function pendingTable(list, shopName) {
  return table(["Date", "Order", "Plan", ">Amount", "UTR", "Note", ""], list.map(o => [sdate(o.submitted || o.ts), o.order_no, o.plan_name, money(o.amount), o.utr || "-", o.payer_note,
    h("div", { class: "acts" }, h("button", { class: "pri", onclick: act(async () => { if (!confirm(`Approve ${money(o.amount)} (UTR ${o.utr}) for ${o.plan_name}? Check your bank or UPI app first.`)) return; await api("approve", { id: o.id }); toast("Approved. Plan is now on."); render(); }) }, "Approve"),
      h("button", { class: "bad", onclick: act(async () => { const r = prompt("Reason for rejecting:"); if (!r) return; await api("reject", { id: o.id, reason: r }); toast("Rejected"); render(); }) }, "Reject"))]));
}
function manual(st) {
  const plans = h("select", {}), days = h("input", { type: "number", value: 30, min: 1 });
  api("plans").then(p => p.plans.forEach(x => plans.append(h("option", { value: x.code }, x.name))));
  return h("div", { class: "row" }, h("label", {}, "Give plan", plans), h("label", {}, "Days", days),
    h("button", { onclick: act(async () => { await api("grant", { plan_code: plans.value, days: days.value }); toast("Plan set"); render(); }) }, "Activate"),
    h("button", { onclick: act(async () => { await api("extend", { days: days.value }); toast("Expiry changed"); render(); }) }, "Extend by days"),
    h("button", { class: "bad", onclick: act(async () => { await api("suspend", { suspend: st.status !== "suspended" }); render(); }) }, st.status === "suspended" ? "Resume shop" : "Suspend shop"));
}
async function payments() {
  const all = await api("payments");
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Payments"), h("p", { class: "mut" }, "A UPI payment cannot be verified by software. Open your bank or UPI app, match the amount and the UTR, then approve."),
    table(["Date", "Shop", "Order", "Plan", ">Amount", "UTR", "Status", ""], all.map(o => [sdate(o.submitted || o.ts), o.shop, o.order_no, o.plan_name, money(o.amount), o.utr || "-", pill(o.status),
      o.status === "submitted" ? h("div", { class: "acts" }, h("button", { class: "pri", onclick: act(async () => { if (!confirm(`Approve ${money(o.amount)} (UTR ${o.utr})?`)) return; await api("approve", { id: o.id }); render(); }) }, "Approve"),
        h("button", { class: "bad", onclick: act(async () => { const r = prompt("Reason:"); if (r) { await api("reject", { id: o.id, reason: r }); render(); } }) }, "Reject")) : o.reason || o.invoice_no || ""]))));
}
async function plans() {
  const d = await api("plans");
  const edit = p => {
    p = p || { code: "", name: "", tagline: "", price: 0, period_days: 30, features: [], max_users: 0, max_items: 0, max_counters: 0, popular: 0, active: 1, sort: 9 };
    const f = {}, boxes = d.features.map(([k, l]) => { const c = h("input", { type: "checkbox", checked: p.features.includes(k) }); f[k] = c; return h("label", { class: "chk" }, c, l); });
    const fr = form([["code", "Code (a-z, 0-9)", p.code], ["name", "Name", p.name], ["tagline", "Tagline", p.tagline], ["price", "Price (₹)", p.price / 100, { type: "number" }],
      ["period_days", "Valid days", p.period_days, { type: "number" }], ["max_users", "Max users (0 = no limit)", p.max_users, { type: "number" }], ["max_items", "Max items (0 = no limit)", p.max_items, { type: "number" }],
      ["max_counters", "Max counters (0 = no limit)", p.max_counters, { type: "number" }], ["sort", "Order", p.sort, { type: "number" }],
      ["popular", "Show 'Most popular'", p.popular ? "1" : "0", { options: [["0", "No"], ["1", "Yes"]] }], ["active", "Visible to shops", p.active ? "1" : "0", { options: [["1", "Yes"], ["0", "No"]] }]],
      "Save plan", async v => { await api("plan", { ...v, features: Object.keys(f).filter(k => f[k].checked) }); closeModal(); toast("Saved"); render(); });
    fr.insertBefore(h("div", {}, h("b", {}, "Features in this plan"), h("div", { class: "feat" }, boxes)), fr.lastChild);
    modal(p.code ? "Edit plan" : "New plan", fr);
  };
  $("#main").replaceChildren(h("div", { class: "card" }, h("div", { class: "row" }, h("h2", { class: "grow" }, "Plans"), h("button", { class: "pri", onclick: () => edit() }, "New plan")),
    table(["Plan", ">Price", ">Days", "Users / Items / Counters", "Features", "Shown", ""], d.plans.map(p => [p.name, money(p.price), p.period_days, `${p.max_users || "∞"} / ${p.max_items || "∞"} / ${p.max_counters || "∞"}`,
      `${p.features.length} of ${d.features.length}`, p.active ? "Yes" : "Hidden", h("button", { onclick: () => edit(p) }, "Edit")])), h("p", { class: "mut" }, "Changing a plan changes it at once for any shop already on it.")));
}
async function coupons() {
  const c = await api("coupons");
  const f = form([["code", "Code", ""], ["percent", "Percent off", 0, { type: "number" }], ["flat", "Or flat ₹ off", 0, { type: "number" }], ["max_uses", "Max uses (0 = no limit)", 0, { type: "number" }], ["valid_to", "Valid till (YYYY-MM-DD)", ""]],
    "Save coupon", async v => { await api("coupon", v); toast("Saved"); render(); });
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Coupons"), f), h("div", { class: "card" }, table(["Code", ">%", ">Flat", ">Used", ">Max", "Till", "On", ""],
    c.map(x => [x.code, x.percent, money(x.flat), x.used, x.max_uses || "∞", x.valid_to || "", x.active ? "Yes" : "No", h("button", { onclick: act(async () => { await api("coupon", { ...x, flat: x.flat / 100, active: x.active ? 0 : 1 }); render(); }) }, x.active ? "Turn off" : "Turn on")]))));
}
async function paySetup() {
  const p = await api("paysettings"), img = h("div", {}, p.qr_image && h("img", { class: "qrpre", src: p.qr_image, alt: "QR" }));
  const file = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp" });
  const f = form([["upi_id", "UPI ID (shop owners get a QR with the exact amount)", p.upi_id], ["payee", "Name shown in UPI app", p.payee],
    ["webhook_url", "Phone alert URL (ntfy.sh topic link, optional)", p.webhook_url], ["grace_days", "Grace days after expiry", p.grace_days, { type: "number" }],
    ["trial_days", "Free trial days for new shops", p.trial_days, { type: "number" }], ["vendor_name", "Your business name (on invoices)", p.vendor_name],
    ["vendor_gstin", "Your GSTIN (optional)", p.vendor_gstin], ["vendor_address", "Your address (on invoices)", p.vendor_address], ["sub_gst_rate", "GST % included in plan price", p.sub_gst_rate, { type: "number" }]],
    "Save", async v => { await api("paysettings", v); toast("Saved"); });
  const up = h("div", { class: "card" }, h("h3", {}, "Static QR image (optional)"), h("p", { class: "mut" }, "Used when no UPI ID is set. A UPI ID is better because the amount is filled in for the payer."), img, file,
    h("div", { class: "row" }, h("button", { onclick: act(async () => {
      const fl = file.files[0]; if (!fl) throw new Error("Choose an image first");
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(fl); });
      await api("paysettings", { qr_image: data }); toast("QR saved"); render(); }) }, "Upload QR"),
      h("button", { class: "bad", onclick: act(async () => { await api("paysettings", { qr_image: "" }); render(); }) }, "Remove QR")));
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "Payment setup"), f), up);
}
async function shop() {
  const d = await api("shop");
  const edit = u => modal(`${u.name} (${u.role})`, form([["email", "Email", u.email, { type: "email" }], ["password", "New password (leave empty to keep)", "", { type: "password", auto: "new-password" }]], "Save",
    async v => { const b = { id: u.id, email: v.email }; if (v.password) b.password = v.password; await api("user", b); closeModal(); toast("Saved. The user is logged out if the password changed."); render(); }));
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, d.shop), h("p", { class: "mut" }, "Only you can change the owner's email and password. The owner cannot do it from the shop screen."),
    table(["Name", "Role", "Email", "Status", ""], d.users.map(u => [u.name, u.role, u.email || "-", u.active ? "Active" : "Off", h("button", { onclick: () => edit(u) }, "Change email / password")]))));
}
async function activity() {
  const l = await api("log"), n = await api("notifications");
  $("#main").replaceChildren(h("div", { class: "card" }, h("div", { class: "row" }, h("h2", { class: "grow" }, "Alerts"), h("button", { onclick: act(async () => { await api("notifications/read", {}); render(); }) }, "Mark all read")),
    table(["When", "", "Message"], n.map(x => [sdate(x.ts), x.is_read ? "" : h("span", { class: "badge" }, "new"), `${x.title}: ${x.body}`]))),
    h("div", { class: "card" }, h("h2", {}, "Admin activity"), table(["When", "Admin", "Action", "Detail"], l.map(x => [sdate(x.ts), x.admin, x.action, x.detail]))));
}
async function account() {
  $("#main").replaceChildren(h("div", { class: "card" }, h("h2", {}, "My admin account"), h("p", { class: "mut" }, `Signed in as ${me.email}. Enter your current password to change anything.`),
    form([["current", "Current password", "", { type: "password", auto: "current-password" }], ["email", "New email (optional)", "", { type: "email" }], ["password", "New password (optional, 8+)", "", { type: "password", auto: "new-password" }]],
      "Update", async v => { const b = { current: v.current }; if (v.email) b.email = v.email; if (v.password) b.password = v.password; await api("account", b);
        if (v.email) { me.email = v.email.toLowerCase(); store.set("adm_user", JSON.stringify(me)); } toast("Updated"); render(); })));
}
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
act(boot)();
