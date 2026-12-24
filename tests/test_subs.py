"""Subscriptions and admin console, tested against a real server process with its own temp data."""
import glob
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


class Subs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
        env = {**os.environ, "POS_DATA": cls.tmp}
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "server.py"), "--port", str(port), "--host", "127.0.0.1"],
                                    env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.base = f"http://127.0.0.1:{port}/api/"
        for _ in range(60):
            try:
                urllib.request.urlopen(cls.base + "boot").close(); break
            except Exception:
                time.sleep(.1)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate(); cls.proc.wait()

    def call(self, path, body=None, token=None, status=200):
        req = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
        try:
            with urllib.request.urlopen(req) as r:
                code, out = r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            code, out = e.code, json.loads(e.read())
        self.assertEqual(code, status, f"{path}: {out}")
        return out

    def sql(self, q, *a):
        db = sqlite3.connect(glob.glob(os.path.join(self.tmp, "*.db"))[0]); db.execute(q, a); db.commit(); db.close()

    def test_flow(self):
        A = self.call("admin/setup", {"name": "Boss", "email": "boss@example.com", "password": "short"}, status=400)
        A = self.call("admin/setup", {"name": "Boss", "email": "Boss@Example.com", "password": "longpassword"})["token"]
        self.call("admin/setup", {"name": "x", "email": "x@example.com", "password": "longpassword"}, status=403)
        self.call("admin/login", {"email": "boss@example.com", "password": "wrong-password"}, status=401)
        self.call("admin/overview", token="bad", status=401)
        T = self.call("setup", {"name": "Malik", "pin": "1234", "email": "malik@shop.in", "scheme": "unregistered"})["token"]
        self.call("admin/overview", token=T, status=401)            # a shop token is not an admin token

        st = self.call("sub/status", token=T)
        self.assertEqual((st["phase"], st["plan"]["code"]), ("trial", "enterprise"))

        # admin chooses a plan structure: Starter lacks purchases and analytics
        self.call("admin/paysettings", {"upi_id": "boss@okhdfc", "payee": "Boss Soft"}, A)
        self.call("admin/paysettings", {"upi_id": "bad id"}, A, 400)
        self.call("admin/paysettings", {"qr_image": "data:image/png;base64,AAAA"}, A, 400)
        self.call("admin/paysettings", {"qr_image": PNG}, A)
        self.call("admin/paysettings", {"webhook_url": "https://127.0.0.1/x"}, A, 400)
        self.call("admin/paysettings", {"webhook_url": "http://ntfy.sh/x"}, A, 400)
        self.call("admin/coupon", {"code": "diwali", "percent": 10, "max_uses": 1}, A)

        o = self.call("sub/checkout", {"plan_code": "starter", "coupon": "DIWALI"}, T)
        self.assertEqual((o["base_price"], o["discount"], o["amount"]), (99900, 9990, 89910))
        self.call("sub/pay", {"id": o["id"], "utr": "123"}, T, 400)
        self.call("sub/pay", {"id": o["id"], "utr": "123456789012"}, T)
        self.call("sub/pay", {"id": o["id"], "utr": "123456789012"}, T, 400)       # not twice
        ov = self.call("admin/overview", token=A)
        self.assertEqual(len(ov["pending"]), 1)
        self.assertTrue(self.call("admin/notifications", token=A)[0]["title"].startswith("Payment"))

        # same UTR cannot be reused on another order
        o2 = self.call("sub/checkout", {"plan_code": "business"}, T)
        self.call("sub/pay", {"id": o2["id"], "utr": "123456789012"}, T, 400)

        # still on trial until approved: purchases allowed
        self.call("purchases", None, T)
        self.call("sub/pay", {"id": o2["id"], "utr": "999999999999"}, T)
        self.call("admin/reject", {"id": o2["id"], "reason": "not received"}, A)
        self.assertEqual(self.call("sub/status", token=T)["last"]["status"], "rejected")
        self.call("admin/approve", {"id": o2["id"]}, A, 404)
        self.call("admin/approve", {"id": o["id"]}, A)
        st = self.call("sub/status", token=T)
        self.assertEqual((st["phase"], st["plan"]["code"]), ("active", "starter"))
        self.call("admin/approve", {"id": o["id"]}, A, 404)

        # gating
        r = self.call("purchases", None, T, 402); self.assertIn("Starter", r["error"])
        self.call("analytics", None, T, 402)
        self.call("audit", None, T, 402)
        self.call("items", None, T)
        self.call("sub/status", token=T)
        # coupon is single-use
        self.call("sub/checkout", {"plan_code": "starter", "coupon": "DIWALI"}, T, 400)

        # starter allows 2 users, 1 counter
        self.call("user", {"name": "Ravi", "pin": "5555", "role": "cashier"}, T)
        self.call("user", {"name": "Sita", "pin": "5555", "role": "cashier"}, T, 402)
        i = self.call("item", {"name": "Soap", "price": "10", "opening_stock": "20"}, T)["id"]
        self.call("sale", {"request_id": "a", "lines": [{"item_id": i, "qty": 1, "price": 10}], "cash": 10, "counter": "Counter 1"}, T)
        self.call("sale", {"request_id": "b", "lines": [{"item_id": i, "qty": 1, "price": 10}], "cash": 10, "counter": "Counter 2"}, T, 402)

        # upgrade: unused days become credit, invoice exists
        up = self.call("sub/checkout", {"plan_code": "enterprise"}, T)
        self.assertTrue(0 < up["credit"] <= 89910)
        self.assertEqual(up["amount"], 1500000 - up["credit"])
        self.call("sub/pay", {"id": up["id"], "utr": "222222222222"}, T)
        self.call("admin/approve", {"id": up["id"]}, A)
        self.call("purchases", None, T)
        inv = self.call(f"sub/invoice?id={up['id']}", None, T)
        self.assertTrue(inv["order"]["invoice_no"].startswith("SUB"))

        # expiry: grace keeps billing, after grace billing stops but reading and backup stay
        self.sql("UPDATE subscription SET expires=datetime('now','-2 days','localtime')")
        self.assertEqual(self.call("sub/status", token=T)["phase"], "grace")
        self.call("sale", {"request_id": "c", "lines": [{"item_id": i, "qty": 1, "price": 10}], "cash": 10}, T)
        self.sql("UPDATE subscription SET expires=datetime('now','-30 days','localtime')")
        self.assertTrue(self.call("sub/status", token=T)["locked"])
        self.call("sale", {"request_id": "d", "lines": [{"item_id": i, "qty": 1, "price": 10}], "cash": 10}, T, 402)
        self.call("items", None, T)
        self.call("sub/plans", None, T)
        # admin extends: back to normal
        self.call("admin/extend", {"days": 40}, A)
        self.call("sale", {"request_id": "e", "lines": [{"item_id": i, "qty": 1, "price": 10}], "cash": 10}, T)
        self.call("admin/suspend", {"suspend": True}, A)
        self.call("sale", {"request_id": "f", "lines": [{"item_id": i, "qty": 1, "price": 10}], "cash": 10}, T, 402)
        self.call("admin/suspend", {"suspend": False}, A)

        # credentials: only the admin can change the owner's password / email
        users = self.call("admin/shop", token=A)["users"]
        owner = [u for u in users if u["role"] == "owner"][0]
        self.call("user", {"id": owner["id"], "role": "owner", "pin": "9999"}, T, 403)
        self.call("admin/user", {"id": owner["id"], "email": "new@shop.in", "password": "7777"}, A)
        self.call("items", None, T, 401)                                     # sessions were revoked
        self.call("login", {"name": "Malik", "pin": "1234"}, status=401)
        self.call("login", {"name": "new@shop.in", "pin": "7777"})           # login by email
        self.call("admin/user", {"id": owner["id"], "email": "bad"}, A, 400)

        # admin changes own credentials; needs the current password
        self.call("admin/account", {"current": "nope", "password": "anotherpass1"}, A, 403)
        self.call("admin/account", {"current": "longpassword", "email": "root@example.com", "password": "anotherpass1"}, A)
        self.call("admin/login", {"email": "boss@example.com", "password": "longpassword"}, status=401)
        self.call("admin/login", {"email": "root@example.com", "password": "anotherpass1"})
        log = self.call("admin/log", None, A)
        self.assertIn("payment approved", [x["action"] for x in log])


if __name__ == "__main__":
    unittest.main()
