"""Platform admin: payments approval, plans, coupons, payment settings, shop credentials."""
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from datetime import datetime, timedelta

import subs
from db import now
from logic import Err, gstin, next_no, num, one, paise, rows, text
from subs import FMT, KEYS, activate, notify, plan_row, platform, state

EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,200}\.[^@\s]{2,}$")


def hash_pw(pw, salt):
    return hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 200_000).hex()


def check_pw(pw):
    pw = str(pw or "")
    if len(pw) < 8:
        raise Err("Password must be at least 8 characters")
    return pw


def check_email(v):
    v = text(v, limit=120).lower()
    if not EMAIL.match(v):
        raise Err("Enter a valid email address")
    return v


def log(c, admin, action, detail):
    c.execute("INSERT INTO admin_log(ts,admin,action,detail) VALUES(?,?,?,?)", (now(), admin["email"], action, detail[:300]))


def create_admin(c, email, name, pw):
    salt = secrets.token_hex(16)
    return c.execute("INSERT INTO admins(email,name,salt,pw_hash) VALUES(?,?,?,?)",
                     (check_email(email), text(name, "Name", True, 40), salt, hash_pw(check_pw(pw), salt))).lastrowid


def new_session(c, aid):
    token = secrets.token_urlsafe(32)
    c.execute("DELETE FROM admin_sessions WHERE expires<?", (int(time.time()),))
    c.execute("INSERT INTO admin_sessions VALUES(?,?,?)", (hashlib.sha256(token.encode()).hexdigest(), aid, int(time.time()) + 8 * 3600))
    a = c.execute("SELECT id,email,name FROM admins WHERE id=?", (aid,)).fetchone()
    return {"token": token, "admin": dict(a)}


def admin_for(c, token):
    a = c.execute("SELECT a.id,a.email,a.name FROM admin_sessions s JOIN admins a ON a.id=s.admin_id"
                  " WHERE s.token_hash=? AND s.expires>?", (hashlib.sha256(token.encode()).hexdigest(), int(time.time()))).fetchone()
    if not a:
        raise Err("Please sign in again", 401)
    return dict(a)


def login(c, d):
    a = c.execute("SELECT * FROM admins WHERE email=?", (text(d.get("email"), limit=120).lower(),)).fetchone()
    if a and hmac.compare_digest(a["pw_hash"], hash_pw(str(d.get("password") or ""), a["salt"])):
        return new_session(c, a["id"])
    return None


def boot(c):
    return {"setup": c.execute("SELECT COUNT(*) FROM admins").fetchone()[0] == 0}


def setup(c, d):
    if c.execute("SELECT 1 FROM admins").fetchone():
        raise Err("Admin already exists", 403)
    aid = create_admin(c, d.get("email"), d.get("name"), d.get("password"))
    return new_session(c, aid)


# ---------- overview ----------
def overview(c, admin, q):
    st = state(c)
    month = now()[:7]
    return {
        "state": st, "shop": c.execute("SELECT value FROM settings WHERE key='shop_name'").fetchone()["value"],
        "pending": rows(c, "SELECT * FROM sub_orders WHERE status='submitted' ORDER BY id"),
        "unread": c.execute("SELECT COUNT(*) FROM notifications WHERE is_read=0").fetchone()[0],
        "revenue_total": c.execute("SELECT COALESCE(SUM(amount),0) FROM sub_orders WHERE status='approved'").fetchone()[0],
        "revenue_month": c.execute("SELECT COALESCE(SUM(amount),0) FROM sub_orders WHERE status='approved' AND decided LIKE ?",
                                   (month + "%",)).fetchone()[0],
        "by_month": rows(c, "SELECT substr(decided,1,7) month, SUM(amount) amount, COUNT(*) orders FROM sub_orders"
                            " WHERE status='approved' GROUP BY 1 ORDER BY 1 DESC LIMIT 12"),
        "by_plan": rows(c, "SELECT plan_name name, COUNT(*) orders, SUM(amount) amount FROM sub_orders"
                           " WHERE status='approved' GROUP BY plan_code"),
    }


def payments(c, admin, q):
    status = q.get("status")
    sql = "SELECT o.*, (SELECT value FROM settings WHERE key='shop_name') shop FROM sub_orders o WHERE status<>'created' "
    if status in ("submitted", "approved", "rejected", "cancelled"):
        return rows(c, sql + "AND status=? ORDER BY id DESC LIMIT 300", (status,))
    return rows(c, sql + "ORDER BY id DESC LIMIT 300")


def approve(c, admin, d):
    o = one(c, "SELECT * FROM sub_orders WHERE id=? AND status='submitted'", (int(d.get("id") or 0),),
            "Only submitted payments can be approved")
    inv = next_no(c, "sub_orders", "invoice_no", "SUB")
    c.execute("UPDATE sub_orders SET status='approved', decided=?, decided_by=?, invoice_no=? WHERE id=?",
              (now(), admin["email"], inv, o["id"]))
    activate(c, o, admin["email"])
    log(c, admin, "payment approved", f"{o['order_no']} ₹{o['amount'] / 100:.2f} UTR {o['utr']} → {o['plan_name']}")
    return {"invoice_no": inv}


def reject(c, admin, d):
    o = one(c, "SELECT * FROM sub_orders WHERE id=? AND status='submitted'", (int(d.get("id") or 0),),
            "Only submitted payments can be rejected")
    reason = text(d.get("reason"), "Reason", True, 160)
    c.execute("UPDATE sub_orders SET status='rejected', decided=?, decided_by=?, reason=?, utr=NULL WHERE id=?",
              (now(), admin["email"], reason, o["id"]))
    log(c, admin, "payment rejected", f"{o['order_no']}: {reason}")
    return {"ok": True}


# ---------- manual control ----------
def grant(c, admin, d):
    plan = plan_row(one(c, "SELECT * FROM plans WHERE code=?", (text(d.get("plan_code")),), "Plan not found"))
    days = int(num(d.get("days"), "Days", 1, 3650))
    c.execute("UPDATE subscription SET plan_code=?, status='active', started=?, expires=?, paid_amount=0, period_days=? WHERE id=1",
              (plan["code"], now(), (datetime.now() + timedelta(days=days)).strftime(FMT), days))
    log(c, admin, "plan granted", f"{plan['name']} for {days} days")
    return {"ok": True}


def extend(c, admin, d):
    days = int(num(d.get("days"), "Days", -3650, 3650))
    s = one(c, "SELECT * FROM subscription WHERE id=1")
    new = datetime.strptime(s["expires"], FMT) + timedelta(days=days)
    c.execute("UPDATE subscription SET expires=? WHERE id=1", (new.strftime(FMT),))
    log(c, admin, "expiry changed", f"{days:+d} days → {new:%Y-%m-%d}")
    return {"ok": True}


def suspend(c, admin, d):
    on = bool(d.get("suspend"))
    s = one(c, "SELECT * FROM subscription WHERE id=1")
    if on:
        c.execute("UPDATE subscription SET status='suspended' WHERE id=1")
    else:
        c.execute("UPDATE subscription SET status=? WHERE id=1", ("active" if s["paid_amount"] or s["period_days"] > 30 else "trial",))
    log(c, admin, "suspended" if on else "resumed", "")
    return {"ok": True}


# ---------- plans & coupons ----------
def plans_list(c, admin, q):
    return {"plans": [plan_row(r) for r in c.execute("SELECT * FROM plans ORDER BY sort,price")], "features": subs.FEATURES}


def plan_save(c, admin, d):
    code = re.sub(r"[^a-z0-9-]", "", text(d.get("code"), "Code", True, 20).lower())
    if not code:
        raise Err("Plan code must use letters and digits")
    feats = [f for f in (d.get("features") or []) if f in KEYS]
    vals = (text(d.get("name"), "Name", True, 30), text(d.get("tagline"), limit=60), paise(d.get("price"), "Price"),
            int(num(d.get("period_days"), "Period days", 1, 3650)), json.dumps(feats),
            int(num(d.get("max_users"), "Max users", 0, 1e5)), int(num(d.get("max_items"), "Max items", 0, 1e7)),
            int(num(d.get("max_counters"), "Max counters", 0, 1e3)), 1 if d.get("popular") else 0,
            0 if d.get("active") in (0, False, "0") else 1, int(num(d.get("sort"), "Sort", 0, 1000)))
    if c.execute("SELECT 1 FROM plans WHERE code=?", (code,)).fetchone():
        c.execute("UPDATE plans SET name=?,tagline=?,price=?,period_days=?,features=?,max_users=?,max_items=?,max_counters=?,"
                  "popular=?,active=?,sort=? WHERE code=?", vals + (code,))
    else:
        c.execute("INSERT INTO plans(code,name,tagline,price,period_days,features,max_users,max_items,max_counters,popular,active,sort)"
                  " VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", (code,) + vals)
    log(c, admin, "plan saved", f"{code} ₹{vals[2] / 100:.2f}")
    return {"ok": True}


def coupons_list(c, admin, q):
    return rows(c, "SELECT * FROM coupons ORDER BY rowid DESC")


def coupon_save(c, admin, d):
    code = re.sub(r"[^A-Za-z0-9]", "", text(d.get("code"), "Code", True, 20)).upper()
    pct, flat = num(d.get("percent"), "Percent", 0, 100), paise(d.get("flat"), "Flat amount")
    if not code or (not pct and not flat):
        raise Err("Give a code and either a percent or a flat discount")
    valid_to = text(d.get("valid_to"), limit=10)
    if valid_to:
        datetime.strptime(valid_to, "%Y-%m-%d")
    c.execute("INSERT INTO coupons(code,percent,flat,max_uses,valid_to,active) VALUES(?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET"
              " percent=excluded.percent, flat=excluded.flat, max_uses=excluded.max_uses, valid_to=excluded.valid_to,"
              " active=excluded.active", (code, pct, flat, int(num(d.get("max_uses"), "Max uses", 0, 1e6)), valid_to,
                                           0 if d.get("active") in (0, False, "0") else 1))
    log(c, admin, "coupon saved", code)
    return {"ok": True}


# ---------- payment settings ----------
def pay_get(c, admin, q):
    p = platform(c)
    return p


def pay_save(c, admin, d):
    p = platform(c)
    out = {}
    for k in ("upi_id", "payee", "vendor_name", "vendor_address"):
        if k in d:
            out[k] = text(d[k], limit=120)
    if out.get("upi_id") and not re.fullmatch(r"[A-Za-z0-9._-]+@[A-Za-z0-9._-]+", out["upi_id"]):
        raise Err("A UPI ID looks like name@bank")
    if "vendor_gstin" in d:
        out["vendor_gstin"] = gstin(d["vendor_gstin"])
    if "webhook_url" in d:
        url = text(d["webhook_url"], limit=300)
        out["webhook_url"] = subs.safe_url(url) if url else ""
    for k, lo, hi in (("grace_days", 0, 60), ("trial_days", 0, 90), ("sub_gst_rate", 0, 40)):
        if k in d:
            out[k] = f"{num(d[k], k, lo, hi):g}"
    if "qr_image" in d:
        out["qr_image"] = image_ok(d["qr_image"])
    for k, v in out.items():
        c.execute("UPDATE platform SET value=? WHERE key=?", (v, k))
    log(c, admin, "payment settings", ", ".join(k for k in out if k != "qr_image") + (" +QR image" if "qr_image" in out else ""))
    return {"ok": True}


MAGIC = {"png": b"\x89PNG\r\n\x1a\n", "jpeg": b"\xff\xd8\xff", "webp": b"RIFF"}


def image_ok(v):
    v = str(v or "")
    if not v:
        return ""
    m = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", v)
    if not m:
        raise Err("QR image must be a PNG, JPEG or WebP file")
    raw = base64.b64decode(m.group(2))
    if len(raw) > 400_000 or not raw.startswith(MAGIC[m.group(1)]):
        raise Err("QR image is too large (max 400 KB) or not a real image")
    return v


# ---------- shop owners ----------
def shop_users(c, admin, q):
    return {"users": rows(c, "SELECT id,name,email,role,active FROM users ORDER BY role='owner' DESC, id"),
            "shop": c.execute("SELECT value FROM settings WHERE key='shop_name'").fetchone()["value"]}


def user_update(c, admin, d):
    u = one(c, "SELECT * FROM users WHERE id=?", (int(d.get("id") or 0),), "User not found")
    if "email" in d:
        email = text(d["email"], limit=120).lower()
        if email:
            check_email(email)
            if c.execute("SELECT 1 FROM users WHERE email=? AND id<>?", (email, u["id"])).fetchone():
                raise Err("This email is used by another user")
        c.execute("UPDATE users SET email=? WHERE id=?", (email, u["id"]))
    if d.get("password"):
        pin = str(d["password"])
        if len(pin) < 4:
            raise Err("Password must be at least 4 characters")
        salt = secrets.token_hex(16)
        from server import hash_pin  # same hashing as the shop login
        c.execute("UPDATE users SET salt=?, pin_hash=? WHERE id=?", (salt, hash_pin(pin, salt), u["id"]))
        c.execute("DELETE FROM sessions WHERE user_id=?", (u["id"],))
    log(c, admin, "shop user updated", f"{u['name']}" + (", email" if "email" in d else "") + (", password" if d.get("password") else ""))
    return {"ok": True}


def account(c, admin, d):
    a = one(c, "SELECT * FROM admins WHERE id=?", (admin["id"],))
    if not hmac.compare_digest(a["pw_hash"], hash_pw(str(d.get("current") or ""), a["salt"])):
        raise Err("Current password is wrong", 403)
    if d.get("email"):
        email = check_email(d["email"])
        if c.execute("SELECT 1 FROM admins WHERE email=? AND id<>?", (email, a["id"])).fetchone():
            raise Err("This email is already used")
        c.execute("UPDATE admins SET email=? WHERE id=?", (email, a["id"]))
    if d.get("password"):
        salt = secrets.token_hex(16)
        c.execute("UPDATE admins SET salt=?, pw_hash=? WHERE id=?", (salt, hash_pw(check_pw(d["password"]), salt), a["id"]))
        c.execute("DELETE FROM admin_sessions WHERE admin_id=? AND token_hash<>?", (a["id"], d.get("_token_hash", "")))
    log(c, admin, "admin account changed", "email" if d.get("email") else "password")
    return {"ok": True}


def notifications(c, admin, q):
    return rows(c, "SELECT * FROM notifications ORDER BY id DESC LIMIT 60")


def notifications_read(c, admin, d):
    c.execute("UPDATE notifications SET is_read=1")
    return {"ok": True}


def admin_log(c, admin, q):
    return rows(c, "SELECT * FROM admin_log ORDER BY id DESC LIMIT 200")


GET = {"/api/admin/overview": overview, "/api/admin/payments": payments, "/api/admin/plans": plans_list,
       "/api/admin/coupons": coupons_list, "/api/admin/paysettings": pay_get, "/api/admin/shop": shop_users,
       "/api/admin/notifications": notifications, "/api/admin/log": admin_log}
POST = {"/api/admin/approve": approve, "/api/admin/reject": reject, "/api/admin/grant": grant, "/api/admin/extend": extend,
        "/api/admin/suspend": suspend, "/api/admin/plan": plan_save, "/api/admin/coupon": coupon_save,
        "/api/admin/paysettings": pay_save, "/api/admin/user": user_update, "/api/admin/account": account,
        "/api/admin/notifications/read": notifications_read}
