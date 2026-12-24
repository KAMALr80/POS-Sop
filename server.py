#!/usr/bin/env python3
"""Kirana POS server. Needs only Python 3.9+, no pip install.

    python server.py            # http://localhost:8000
    python server.py --port 9000
"""
import argparse
import hashlib
import hmac
import json
import os
import secrets
import socket
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlparse

import admin
import db
import features
import subs
import logic
import more
from logic import Err

STATIC = os.path.join(db.BASE, "static")
FILES = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
         "/style.css": ("style.css", "text/css"),
         "/advance.js": ("advance.js", "text/javascript"), "/qrcode.js": ("vendor/qrcode.js", "text/javascript"),
         "/jsbarcode.js": ("vendor/jsbarcode.js", "text/javascript"), "/more.js": ("more.js", "text/javascript"),
         "/display": ("display.html", "text/html"), "/display.js": ("display.js", "text/javascript"),
         "/admin": ("admin.html", "text/html"), "/admin.js": ("admin.js", "text/javascript"),
         "/admin.css": ("admin.css", "text/css"), "/subscription.js": ("subscription.js", "text/javascript"),
         "/manifest.json": ("manifest.json", "application/manifest+json"),
         "/icon-192.png": ("icon-192.png", "image/png"), "/icon-512.png": ("icon-512.png", "image/png")}
MAX_BODY = 5 * 1024 * 1024
FAILS = {}  # ip -> (count, locked_until)


# ---------- login ----------
def hash_pin(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), 200_000).hex()


def th(token):
    return hashlib.sha256(token.encode()).hexdigest()


def check_pin(pin):
    pin = str(pin or "")
    if len(pin) < 4:
        raise Err("PIN/password must be at least 4 characters")
    return pin


def add_user(c, name, pin, role):
    salt = secrets.token_hex(16)
    return c.execute("INSERT INTO users(name,role,salt,pin_hash) VALUES(?,?,?,?)",
                     (name, role, salt, hash_pin(pin, salt))).lastrowid


def new_session(c, uid):
    token = secrets.token_urlsafe(32)
    c.execute("DELETE FROM sessions WHERE expires<?", (int(time.time()),))
    c.execute("INSERT INTO sessions VALUES(?,?,?)", (th(token), uid, int(time.time()) + 14 * 3600))
    u = c.execute("SELECT id,name,role FROM users WHERE id=?", (uid,)).fetchone()
    return {"token": token, "user": dict(u)}


def login(data, ip):
    count, until = FAILS.get(ip, (0, 0))
    if time.time() < until:
        raise Err("Too many wrong attempts. Try again in 1 minute.", 429)
    with db.tx(write=True) as c:
        who = str(data.get("name", "")).strip()
        u = c.execute("SELECT * FROM users WHERE (name=? OR (email<>'' AND email=? COLLATE NOCASE)) AND active=1", (who, who)).fetchone()
        if u and hmac.compare_digest(u["pin_hash"], hash_pin(str(data.get("pin", "")), u["salt"])):
            FAILS.pop(ip, None)
            return new_session(c, u["id"])
    count += 1
    FAILS[ip] = (0, time.time() + 60) if count >= 8 else (count, 0)
    raise Err("Wrong name or PIN", 401)


def users_list(c, user, q):
    return logic.rows(c, "SELECT id,name,role,active FROM users ORDER BY id")


def user_save(c, user, d):
    uid = int(d.get("id") or 0)
    role = "owner" if d.get("role") == "owner" else "cashier"
    active = 0 if d.get("active") in (0, False, "0") else 1
    if not uid:
        name = logic.text(d.get("name"), "Name", True, 30)
        if c.execute("SELECT 1 FROM users WHERE name=?", (name,)).fetchone():
            raise Err("A user with this name already exists")
        add_user(c, name, check_pin(d.get("pin")), role)
        logic.audit(c, user, "new user", f"{name} ({role})")
    else:
        if uid == user["id"] and (role != "owner" or not active):
            raise Err("You cannot disable or demote yourself")
        t = logic.one(c, "SELECT name, role FROM users WHERE id=?", (uid,))
        if (t["role"] == "owner" or role == "owner") and (d.get("pin") or role != t["role"]) \
                and c.execute("SELECT 1 FROM admins").fetchone():
            raise Err("Owner password and role can only be changed by the platform admin", 403)
        c.execute("UPDATE users SET role=?, active=? WHERE id=?", (role, active, uid))
        logic.audit(c, user, "user changed", f"{t['name']}: {role}, {'active' if active else 'disabled'}"
                    + (", new PIN" if d.get("pin") else ""))
        if d.get("pin"):
            salt = secrets.token_hex(16)
            c.execute("UPDATE users SET salt=?, pin_hash=? WHERE id=?", (salt, hash_pin(check_pin(d["pin"]), salt), uid))
        if uid != user["id"]:
            c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    return {"ok": True}


# ---------- routes: path -> (function, owner_only) ----------
GET = {
    "/api/items": (logic.items_list, False), "/api/customers": (logic.customers_list, False),
    "/api/customer/ledger": (logic.customer_ledger, False), "/api/sale": (logic.sale_get, False),
    "/api/sales": (logic.sales_list, False), "/api/held": (logic.held_list, False),
    "/api/settings": (logic.settings_get, False),
    "/api/sub/status": (subs.status, False), "/api/sub/plans": (subs.plans_list, True), "/api/sub/order": (subs.order_get, True),
    "/api/sub/history": (subs.history, True), "/api/sub/invoice": (subs.invoice, True),
    "/api/loyalty": (more.offers_info, False), "/api/customer/profile": (more.customer_profile, False),
    "/api/analytics": (more.analytics, True), "/api/daybook": (more.daybook, True),
    "/api/shift": (features.shift_get, False), "/api/expenses": (features.expenses_list, False),
    "/api/dashboard": (features.dashboard, True), "/api/reorder": (features.reorder, True),
    "/api/expiring": (features.expiring, True), "/api/audit": (features.audit_list, True),
    "/api/suppliers": (logic.suppliers_list, True), "/api/supplier/ledger": (logic.supplier_ledger, True),
    "/api/purchases": (logic.purchases_list, True), "/api/report": (logic.report, True),
    "/api/stock/history": (logic.stock_history, True), "/api/users": (users_list, True),
}
POST = {
    "/api/sub/checkout": (subs.checkout, True), "/api/sub/pay": (subs.pay, True), "/api/sub/cancel": (subs.cancel, True),
    "/api/stocktake": (more.stocktake, True),
    "/api/shift/open": (features.shift_open, False), "/api/shift/close": (features.shift_close, False),
    "/api/expense": (features.expense_add, False), "/api/expense/delete": (features.expense_delete, True),
    "/api/expiry/clear": (features.expiry_clear, True),
    "/api/sale": (logic.sale_create, False), "/api/held": (logic.held_save, False),
    "/api/held/take": (logic.held_take, False), "/api/customer": (logic.customer_save, False),
    "/api/customer/pay": (logic.customer_pay, False),
    "/api/item": (logic.item_save, True), "/api/item/delete": (logic.item_delete, True),
    "/api/items/import": (logic.items_import, True), "/api/stock/adjust": (logic.stock_adjust, True),
    "/api/return": (logic.sale_return, True), "/api/supplier": (logic.supplier_save, True),
    "/api/supplier/pay": (logic.supplier_pay, True), "/api/purchase": (logic.purchase_create, True),
    "/api/purchase/cancel": (logic.purchase_cancel, True), "/api/settings": (logic.settings_save, True),
    "/api/user": (user_save, True),
}


class Handler(BaseHTTPRequestHandler):
    server_version = "KiranaPOS"
    timeout = 30

    def log_message(self, *a):
        pass

    def send(self, status, body, ctype="application/json", extra=None):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        textual = ctype.startswith(("text/", "application/json", "application/manifest"))
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if textual else ""))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        return self.client_address[0] in ("127.0.0.1", "::1")

    def token(self):
        h = self.headers.get("Authorization", "")
        return h[7:] if h.startswith("Bearer ") else ""

    def user(self, c):
        u = c.execute("SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id"
                      " WHERE s.token_hash=? AND s.expires>? AND u.active=1", (th(self.token()), int(time.time()))).fetchone()
        if not u:
            raise Err("Please log in again", 401)
        return dict(u)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n < 0 or n > MAX_BODY:
            raise Err("Request is too large", 413)
        if "application/json" not in self.headers.get("Content-Type", ""):
            raise Err("JSON expected", 415)
        d = json.loads(self.rfile.read(n) or b"{}")
        if not isinstance(d, dict):
            raise Err("Invalid data")
        return d

    def run(self, method):
        try:
            url = urlparse(self.path)
            path, query = url.path, dict(parse_qsl(url.query))
            if method == "GET" and path in FILES:
                name, ctype = FILES[path]
                with open(os.path.join(STATIC, name), "rb") as f:
                    return self.send(200, f.read(), ctype)
            if method == "GET" and path == "/api/boot":
                with db.tx() as c:
                    n = c.execute("SELECT COUNT(*) n FROM users").fetchone()["n"]
                    return self.send(200, {"setup": n == 0, "local": self.local(), "shop": logic.settings(c)["shop_name"]})
            if method == "POST" and path == "/api/setup":
                d = self.body()
                if not self.local():
                    raise Err("First-time setup must be done on the server computer", 403)
                with db.tx(write=True) as c:
                    if c.execute("SELECT 1 FROM users").fetchone():
                        raise Err("Setup is already done", 403)
                    uid = add_user(c, logic.text(d.get("name"), "Name", True, 30), check_pin(d.get("pin")), "owner")
                    if d.get("email"):
                        c.execute("UPDATE users SET email=? WHERE id=?", (admin.check_email(d["email"]), uid))
                    logic.settings_save(c, {"id": uid}, {k: d[k] for k in ("shop_name", "gstin", "scheme") if k in d})
                    result = new_session(c, uid)
                return self.send(200, result)
            if path.startswith("/api/admin/"):
                return self.send(200, self.admin_api(method, path, query))
            if method == "POST" and path == "/api/login":
                return self.send(200, login(self.body(), self.client_address[0]))
            if method == "GET" and path == "/api/backup":
                with db.tx() as c:
                    if self.user(c)["role"] != "owner":
                        raise Err("Owner only", 403)
                p = db.backup("manual")
                with open(p, "rb") as f:
                    return self.send(200, f.read(), "application/octet-stream",
                                     {"Content-Disposition": f'attachment; filename="{os.path.basename(p)}"'})
            if method == "POST" and path == "/api/logout":
                with db.tx(write=True) as c:
                    c.execute("DELETE FROM sessions WHERE token_hash=?", (th(self.token()),))
                return self.send(200, {"ok": True})
            route = (GET if method == "GET" else POST).get(path)
            if not route:
                raise Err("Page not found", 404)
            fn, owner_only = route
            data = query if method == "GET" else self.body()
            with db.tx(write=method == "POST") as c:
                u = self.user(c)
                if owner_only and u["role"] != "owner":
                    raise Err("Only the owner can do this", 403)
                subs.guard(c, u, method, path, data)
                result = fn(c, u, data)
            self.send(200, result)  # reply only after commit
        except Err as e:
            self.send(e.status, {"error": str(e)})
        except (ValueError, TypeError, AttributeError, KeyError):
            traceback.print_exc()
            self.send(400, {"error": "Invalid data"})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            traceback.print_exc()
            self.send(500, {"error": "Server error. See the server window for details."})

    def admin_api(self, method, path, query):
        ip = self.client_address[0]
        if method == "GET" and path == "/api/admin/boot":
            with db.tx() as c:
                return {**admin.boot(c), "local": self.local()}
        if method == "POST" and path in ("/api/admin/setup", "/api/admin/login"):
            d = self.body()
            if path.endswith("setup"):
                if not self.local():
                    raise Err("Create the admin account on the server computer", 403)
                with db.tx(write=True) as c:
                    return admin.setup(c, d)
            count, until = FAILS.get("a" + ip, (0, 0))
            if time.time() < until:
                raise Err("Too many wrong attempts. Try again in 1 minute.", 429)
            with db.tx(write=True) as c:
                r = admin.login(c, d)
            if r:
                FAILS.pop("a" + ip, None)
                return r
            FAILS["a" + ip] = (0, time.time() + 60) if count + 1 >= 8 else (count + 1, 0)
            raise Err("Wrong email or password", 401)
        if method == "POST" and path == "/api/admin/logout":
            with db.tx(write=True) as c:
                c.execute("DELETE FROM admin_sessions WHERE token_hash=?", (th(self.token()),))
            return {"ok": True}
        route = (admin.GET if method == "GET" else admin.POST).get(path)
        if not route:
            raise Err("Page not found", 404)
        data = query if method == "GET" else self.body()
        with db.tx(write=method == "POST") as c:
            a = admin.admin_for(c, self.token())
            data["_token_hash"] = th(self.token())
            return route(c, a, data)

    def do_GET(self):
        self.run("GET")

    def do_POST(self):
        self.run("POST")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # on Windows SO_REUSEADDR lets two servers share a port, so keep it off
    allow_reuse_address = os.name != "nt"


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def auto_backup():
    last_day = None
    while True:
        day = time.strftime("%Y%m%d")
        try:
            if day != last_day:
                db.backup()
                last_day = day
        except Exception:
            traceback.print_exc()
        time.sleep(3600)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="0.0.0.0")
    a = ap.parse_args()
    db.init()
    if os.environ.get("POS_ADMIN_EMAIL") and os.environ.get("POS_ADMIN_PASSWORD"):
        with db.tx(write=True) as c:
            if not c.execute("SELECT 1 FROM admins").fetchone():
                admin.create_admin(c, os.environ["POS_ADMIN_EMAIL"], "Admin", os.environ["POS_ADMIN_PASSWORD"])
    try:
        srv = Server((a.host, a.port), Handler)
    except OSError:
        sys.exit(f"Port {a.port} is busy. Is the POS already running?")
    threading.Thread(target=auto_backup, daemon=True).start()
    print("=" * 56)
    print(" Kirana POS is running. Do not close this window.")
    print(f"This computer  : http://localhost:{a.port}")
    print(f"Other counters : http://{lan_ip()}:{a.port}")
    print("=" * 56, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
