"""Subscriptions: plans, feature gating, orders paid by UPI and approved by the platform admin."""
import ipaddress
import json
import socket
import threading
import urllib.request
from datetime import datetime, timedelta
from urllib.parse import urlparse

from db import now
from logic import Err, half_up, next_no, num, one, paise, rows, text

FEATURES = [
    ("billing", "Billing, GST invoices and returns"), ("inventory", "Inventory and barcode labels"),
    ("customers", "Customers and credit ledger"), ("register", "Cash register and expenses"),
    ("purchase", "Purchases and supplier ledger"), ("loyalty", "Offers, bulk pricing and loyalty points"),
    ("stocktake", "Stock take by scanning"), ("reorder", "Reorder and expiry alerts"),
    ("display", "Customer screen and UPI QR at billing"), ("import", "CSV import"),
    ("analytics", "Advanced analytics and day book"), ("audit", "Audit log"),
]
KEYS = [k for k, _ in FEATURES]
FMT = "%Y-%m-%d %H:%M:%S"
DEFAULT_PLANS = [
    ("starter", "Starter", "For a small counter", 99900, 90, ["billing", "inventory", "customers", "register"], 2, 500, 1, 0),
    ("business", "Business", "For a growing store", 499900, 365,
     ["billing", "inventory", "customers", "register", "purchase", "loyalty", "stocktake", "reorder", "display", "import"], 5, 5000, 3, 1),
    ("enterprise", "Enterprise", "Everything, no limits", 1500000, 365, KEYS, 0, 0, 0, 0),
]
PLATFORM_DEFAULTS = {"upi_id": "", "payee": "", "qr_image": "", "webhook_url": "", "grace_days": "7", "trial_days": "14",
                     "vendor_name": "", "vendor_gstin": "", "vendor_address": "", "sub_gst_rate": "0"}

# path -> feature that must be in the plan
GATED = {
    "/api/suppliers": "purchase", "/api/supplier/ledger": "purchase", "/api/purchases": "purchase",
    "/api/supplier": "purchase", "/api/supplier/pay": "purchase", "/api/purchase": "purchase", "/api/purchase/cancel": "purchase",
    "/api/analytics": "analytics", "/api/daybook": "analytics", "/api/audit": "audit",
    "/api/stocktake": "stocktake", "/api/reorder": "reorder", "/api/expiring": "reorder", "/api/expiry/clear": "reorder",
    "/api/shift": "register", "/api/shift/open": "register", "/api/shift/close": "register", "/api/expenses": "register",
    "/api/expense": "register", "/api/expense/delete": "register", "/api/items/import": "import",
    "/api/loyalty": "loyalty", "/api/customer/profile": "loyalty",
}
LABELS = dict(FEATURES)


def seed(c):
    for k, v in PLATFORM_DEFAULTS.items():
        c.execute("INSERT OR IGNORE INTO platform VALUES(?,?)", (k, v))
    if not c.execute("SELECT 1 FROM plans").fetchone():
        for i, (code, name, tag, price, days, feats, mu, mi, mc, pop) in enumerate(DEFAULT_PLANS):
            c.execute("INSERT INTO plans VALUES(?,?,?,?,?,?,?,?,?,?,1,?)",
                      (code, name, tag, price, days, json.dumps(feats), mu, mi, mc, pop, i))
    if not c.execute("SELECT 1 FROM subscription").fetchone():
        days = int(platform(c)["trial_days"])
        c.execute("INSERT INTO subscription VALUES(1,'enterprise','trial',?,?,0,?)",
                  (now(), (datetime.now() + timedelta(days=days)).strftime(FMT), days))


def platform(c):
    return {r["key"]: r["value"] for r in c.execute("SELECT * FROM platform")}


def plan_row(r):
    d = dict(r)
    d["features"] = json.loads(d["features"])
    return d


def notify(c, kind, title, body, ref=None):
    c.execute("INSERT INTO notifications(ts,kind,title,body,ref) VALUES(?,?,?,?,?)", (now(), kind, title, body, ref))
    url = platform(c)["webhook_url"]
    if url:
        threading.Thread(target=push, args=(url, title, body), daemon=True).start()


def safe_url(url):
    u = urlparse(url)
    if u.scheme != "https" or not u.hostname:
        raise Err("Webhook must be an https:// address")
    try:
        for info in socket.getaddrinfo(u.hostname, u.port or 443, proto=socket.IPPROTO_TCP):
            if not ipaddress.ip_address(info[4][0]).is_global:
                raise Err("Webhook must point to a public address")
    except socket.gaierror:
        raise Err("Webhook address could not be resolved")
    return url


def push(url, title, body):
    """ntfy.sh style: POST the message text, title in a header. Best effort, never blocks a request."""
    try:
        safe_url(url)
        req = urllib.request.Request(url, data=body.encode()[:500], method="POST",
                                     headers={"Title": title.encode("ascii", "ignore").decode()[:80] or "POS", "Priority": "high"})
        urllib.request.urlopen(req, timeout=8).close()
    except Exception:
        pass


# ---------- state ----------
def state(c):
    s = one(c, "SELECT * FROM subscription WHERE id=1")
    plan = plan_row(one(c, "SELECT * FROM plans WHERE code=?", (s["plan_code"],)))
    exp = datetime.strptime(s["expires"], FMT)
    grace = int(platform(c)["grace_days"] or 0)
    left = (exp - datetime.now()).total_seconds() / 86400
    if s["status"] == "suspended":
        phase = "locked"
    elif left >= 0:
        phase = "trial" if s["status"] == "trial" else "active"
    elif left > -grace:
        phase = "grace"
    else:
        phase = "locked"
    return {"plan": plan, "status": s["status"], "phase": phase, "started": s["started"], "expires": s["expires"],
            "days_left": int(left) if left >= 0 else -int(-left), "grace_days": grace, "paid_amount": s["paid_amount"],
            "period_days": s["period_days"], "locked": phase == "locked", "features": plan["features"]}


def guard(c, user, method, path, data):
    """Called for every signed-in request. Raises 402 when the plan does not allow it."""
    st = state(c)
    if path.startswith("/api/sub/") or path in ("/api/logout", "/api/shift/close"):
        return
    if st["locked"] and method == "POST":
        raise Err("Your subscription has ended, so changes are paused (view-only). Renew under Subscription.", 402)
    feat = GATED.get(path)
    if feat and feat not in st["features"]:
        raise Err(f"{LABELS[feat]} is not included in your {st['plan']['name']} plan. Upgrade under Subscription.", 402)
    if method != "POST":
        return
    p = st["plan"]

    def count(sql, *a):
        return c.execute(sql, a).fetchone()[0]
    if path == "/api/user" and not data.get("id") and p["max_users"] and \
            count("SELECT COUNT(*) FROM users WHERE active=1") >= p["max_users"]:
        raise Err(f"Your {p['name']} plan allows {p['max_users']} users. Upgrade to add more.", 402)
    if path == "/api/item" and not data.get("id") and p["max_items"] and \
            count("SELECT COUNT(*) FROM items WHERE active=1") >= p["max_items"]:
        raise Err(f"Your {p['name']} plan allows {p['max_items']} items. Upgrade to add more.", 402)
    if path == "/api/sale":
        if p["max_counters"]:
            since = (datetime.now() - timedelta(days=30)).strftime(FMT)
            names = {r[0] for r in c.execute("SELECT DISTINCT counter FROM sales WHERE ts>=?", (since,))}
            names.add(text(data.get("counter"), limit=20) or "Counter 1")
            if len(names) > p["max_counters"]:
                raise Err(f"Your {p['name']} plan allows {p['max_counters']} counter(s). Upgrade to use more.", 402)
        if data.get("redeem_points") and "loyalty" not in st["features"]:
            raise Err("Loyalty points are not included in your plan. Upgrade under Subscription.", 402)
    if path == "/api/item" and "loyalty" not in st["features"] and \
            any(str(data.get(k) or "").strip() not in ("", "0") for k in ("offer_price", "bulk_price", "bulk_qty")):
        raise Err("Offer and bulk prices are not included in your plan. Upgrade under Subscription.", 402)


# ---------- owner side ----------
def public_pay_info(c):
    p = platform(c)
    return {k: p[k] for k in ("upi_id", "payee", "qr_image")}


def status(c, user, q):
    st = state(c)
    pending = rows(c, "SELECT id,order_no,plan_name,amount,status,reason FROM sub_orders WHERE status IN ('created','submitted')"
                      " ORDER BY id DESC LIMIT 1")
    last = rows(c, "SELECT order_no,plan_name,status,reason,decided FROM sub_orders WHERE status IN ('approved','rejected')"
                   " ORDER BY id DESC LIMIT 1")
    st["usage"] = {"users": c.execute("SELECT COUNT(*) FROM users WHERE active=1").fetchone()[0],
                   "items": c.execute("SELECT COUNT(*) FROM items WHERE active=1").fetchone()[0]}
    st["pending"] = pending[0] if pending else None
    st["last"] = last[0] if last else None
    return st


def plans_list(c, user, q):
    return {"plans": [plan_row(r) for r in c.execute("SELECT * FROM plans WHERE active=1 ORDER BY sort,price")],
            "features": FEATURES, "pay": public_pay_info(c), "state": state(c)}


def price_for(c, plan, coupon_code):
    st = state(c)
    cur = st["plan"]
    credit = 0
    if st["status"] == "active" and st["phase"] in ("active", "grace") and plan["code"] != cur["code"]:
        if plan["price"] < cur["price"]:
            raise Err("You can move to a cheaper plan after your current plan ends.")
        if st["days_left"] > 0 and st["period_days"]:
            credit = min(plan["price"], half_up(st["paid_amount"] * st["days_left"], st["period_days"]))
    discount, code = 0, ""
    if coupon_code:
        cp = c.execute("SELECT * FROM coupons WHERE code=? AND active=1", (coupon_code.strip(),)).fetchone()
        if not cp or (cp["valid_to"] and cp["valid_to"] < now()[:10]) or (cp["max_uses"] and cp["used"] >= cp["max_uses"]):
            raise Err("This coupon is not valid")
        code = cp["code"]
        discount = half_up(plan["price"] * int(cp["percent"] * 100), 10000) if cp["percent"] else cp["flat"]
    discount = min(discount, plan["price"] - credit)
    return credit, discount, code, max(0, plan["price"] - credit - discount)


def checkout(c, user, d):
    plan = plan_row(one(c, "SELECT * FROM plans WHERE code=? AND active=1", (text(d.get("plan_code")),), "Plan not found"))
    credit, discount, code, amount = price_for(c, plan, text(d.get("coupon"), limit=30))
    c.execute("UPDATE sub_orders SET status='cancelled' WHERE status='created'")
    no = next_no(c, "sub_orders", "order_no", "ORD")
    oid = c.execute("INSERT INTO sub_orders(order_no,plan_code,plan_name,ts,base_price,credit,discount,coupon,amount,period_days,"
                    "status,user_id) VALUES(?,?,?,?,?,?,?,?,?,?,'created',?)",
                    (no, plan["code"], plan["name"], now(), plan["price"], credit, discount, code, amount,
                     plan["period_days"], user["id"])).lastrowid
    return order_get(c, user, {"id": oid})


def order_get(c, user, q):
    o = one(c, "SELECT * FROM sub_orders WHERE id=?", (int(q.get("id") or 0),), "Order not found")
    o["pay"] = public_pay_info(c)
    return o


def pay(c, user, d):
    o = one(c, "SELECT * FROM sub_orders WHERE id=?", (int(d.get("id") or 0),), "Order not found")
    if o["status"] != "created":
        raise Err("This order is already " + o["status"])
    utr = text(d.get("utr"), limit=30).replace(" ", "")
    if o["amount"] > 0 and not (utr.isdigit() and len(utr) == 12):
        raise Err("Enter the 12-digit UTR / reference number from your UPI app")
    if utr and c.execute("SELECT 1 FROM sub_orders WHERE utr=?", (utr,)).fetchone():
        raise Err("This UTR was already used for another order")
    c.execute("UPDATE sub_orders SET status='submitted', utr=?, payer_note=?, submitted=? WHERE id=?",
              (utr or None, text(d.get("note"), limit=120), now(), o["id"]))
    shop = c.execute("SELECT value FROM settings WHERE key='shop_name'").fetchone()["value"]
    notify(c, "payment", "Payment to verify",
           f"{shop} paid ₹{o['amount'] / 100:.2f} for {o['plan_name']}. UTR {utr or '-'}. Please check and approve.", o["id"])
    return {"ok": True}


def cancel(c, user, d):
    c.execute("UPDATE sub_orders SET status='cancelled' WHERE id=? AND status='created'", (int(d.get("id") or 0),))
    return {"ok": True}


def history(c, user, q):
    return rows(c, "SELECT id,order_no,plan_name,ts,amount,status,utr,reason,invoice_no FROM sub_orders"
                   " WHERE status<>'cancelled' ORDER BY id DESC LIMIT 100")


def invoice(c, user, q):
    o = one(c, "SELECT * FROM sub_orders WHERE id=? AND status='approved'", (int(q.get("id") or 0),), "Invoice not found")
    p = platform(c)
    rate = float(p["sub_gst_rate"] or 0)
    gst = o["amount"] - half_up(o["amount"] * 10000, int(10000 + rate * 100)) if rate else 0
    shop = {k: v for k, v in c.execute("SELECT key,value FROM settings WHERE key IN ('shop_name','address','gstin','phone')")}
    return {"order": o, "vendor": {k: p[k] for k in ("vendor_name", "vendor_gstin", "vendor_address", "payee")},
            "shop": shop, "gst_rate": rate, "gst": gst, "taxable": o["amount"] - gst}


def my_notices(c, user, q):
    """What the shop owner should see: decisions on their payments."""
    return rows(c, "SELECT order_no, plan_name, status, reason, decided FROM sub_orders WHERE status IN ('approved','rejected')"
                   " ORDER BY id DESC LIMIT 3")


def activate(c, order, by):
    """Apply an approved order to the subscription. Renewals extend from the current expiry."""
    st = state(c)
    plan = plan_row(one(c, "SELECT * FROM plans WHERE code=?", (order["plan_code"],)))
    days = order["period_days"]
    same = st["plan"]["code"] == plan["code"] and st["status"] == "active" and st["days_left"] >= 0
    if same:
        base = datetime.strptime(st["expires"], FMT)
        c.execute("UPDATE subscription SET expires=?, paid_amount=paid_amount+?, period_days=period_days+?, status='active'"
                  " WHERE id=1", ((base + timedelta(days=days)).strftime(FMT), order["amount"], days))
    else:
        c.execute("UPDATE subscription SET plan_code=?, status='active', started=?, expires=?, paid_amount=?, period_days=?"
                  " WHERE id=1", (plan["code"], now(), (datetime.now() + timedelta(days=days)).strftime(FMT),
                                  order["amount"], days))
    if order["coupon"]:
        c.execute("UPDATE coupons SET used=used+1 WHERE code=?", (order["coupon"],))
