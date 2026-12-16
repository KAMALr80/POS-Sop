"""Run: python -m unittest discover -s tests  (uses a temporary folder, never real data)"""
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

TMP = tempfile.mkdtemp()
os.environ["POS_DATA"] = TMP
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import db  # noqa: E402
import more  # noqa: E402
import server  # noqa: E402


class POS(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db.init()
        cls.srv = server.Server(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.srv.server_port}/api/"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        shutil.rmtree(TMP, ignore_errors=True)

    def call(self, path, body=None, token=None, status=200):
        req = urllib.request.Request(self.url + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
        try:
            with urllib.request.urlopen(req) as r:
                code, out = r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            code, out = e.code, json.loads(e.read())
        self.assertEqual(code, status, f"{path}: {out}")
        return out

    def test_0_full_day(self):
        T = self.call("setup", {"name": "Malik", "pin": "1234", "gstin": "27ABCDE1234F1Z5"})["token"]
        self.call("setup", {"name": "x", "pin": "1234"}, status=403)
        post = lambda p, b, s=200, t=None: self.call(p, b, t or T, s)
        get = lambda p, s=200, t=None: self.call(p, None, t or T, s)
        a = post("item", {"name": "Biscuit", "barcode": "890100", "price": "105", "mrp": "110", "cost": "84",
                          "gst_rate": 5, "hsn": "1905", "opening_stock": "100"})["id"]
        b = post("item", {"name": "Cheeni loose", "unit": "kg", "price": "44.50", "opening_stock": "50"})["id"]
        post("item", {"name": "Mehenga", "price": "120", "mrp": "100"}, 400)
        post("item", {"name": "Dup", "price": "1", "barcode": "890100"}, 400)
        cust = post("customer", {"name": "Ramesh", "phone": "9876543210", "opening": "50"})["id"]

        bill = {"request_id": "r1", "lines": [{"item_id": a, "qty": 2, "price": 105}, {"item_id": b, "qty": 1.25, "price": 44.5}],
                "discount": 0, "cash": 166, "customer_id": cust, "credit": 100}
        s = post("sale", bill)
        # 210.00 + 55.63 = 265.63 -> 266.00
        self.assertEqual((s["subtotal"], s["total"], s["roundoff"]), (26563, 26600, 37))
        self.assertEqual((s["cgst"], s["sgst"], s["taxable"]), (500, 500, 25563))
        self.assertTrue(s["invoice_no"].endswith("/000001"))
        self.assertEqual(post("sale", bill)["id"], s["id"], "a retry must not bill twice")
        post("sale", {**bill, "discount": 1}, 409)
        post("sale", {**bill, "request_id": "r2", "cash": 1}, 400)
        stock = {i["id"]: i["stock"] for i in get("items")}
        self.assertEqual(stock, {a: 98000, b: 48750})

        # partial return reduces credit first; returning the rest matches the total exactly
        line_a, line_b = s["lines"][0]["id"], s["lines"][1]["id"]
        r1 = post("return", {"sale_id": s["id"], "qty": {line_a: 1}, "reason": "kharab"})
        self.assertEqual((r1["total"], r1["credit"], r1["cash"]), (10500, 10500, 0))
        post("return", {"sale_id": s["id"], "qty": {line_a: 2}, "reason": "x"}, 400)
        r2 = post("return", {"sale_id": s["id"], "qty": {line_a: 1, line_b: 1.25}, "reason": "cancel"})
        self.assertEqual(r1["total"] + r2["total"], s["total"])
        self.assertEqual({i["id"]: i["stock"] for i in get("items")}, {a: 100000, b: 50000})
        rep = get("report")
        self.assertEqual((rep["profit"], sum(g["amount"] for g in rep["gst"]), rep["gst"][-1]["cgst"]), (0, 0, 0))

        # purchase, weighted average cost, supplier ledger
        sup = post("supplier", {"name": "Gupta Traders"})["id"]
        p = post("purchase", {"supplier_id": sup, "bill_no": "G1", "paid": 500, "lines": [{"item_id": a, "qty": 100, "cost": 90}]})
        self.assertEqual(get("suppliers")[0]["balance"], 900000 - 50000)
        item = next(i for i in get("items") if i["id"] == a)
        self.assertEqual((item["cost"], item["stock"]), (8700, 200000))
        post("purchase", {"supplier_id": sup, "bill_no": "G1", "lines": [{"item_id": a, "qty": 1, "cost": 1}]}, 400)
        post("purchase/cancel", {"id": p["id"]})

        # cashier permissions
        post("user", {"name": "Raju", "pin": "5555", "role": "cashier"})
        C = self.call("login", {"name": "raju", "pin": "5555"})["token"]
        self.assertNotIn("cost", get("items", t=C)[0])
        get("report", 403, C)
        post("item", {"name": "z", "price": 1}, 403, C)
        self.call("items", status=401)

        # CSV import: nothing is saved if any row is wrong
        post("items/import", {"rows": [{"name": "Naya", "price": "10"}, {"name": "Bad", "price": "abc"}]}, 400)
        self.assertEqual(len(get("items")), 2)

        # 80 bills from 8 counters at once: numbers consecutive, stock correct
        before = next(i for i in get("items") if i["id"] == a)["stock"]
        one = lambda n: post("sale", {"request_id": f"c{n}", "counter": f"C{n % 8}", "cash": 105,
                                      "lines": [{"item_id": a, "qty": 1, "price": 105}]})["invoice_no"]
        with ThreadPoolExecutor(8) as ex:
            numbers = list(ex.map(one, range(80)))
        self.assertEqual(sorted(int(n.split("/")[1]) for n in numbers), list(range(2, 82)))
        self.assertEqual(next(i for i in get("items") if i["id"] == a)["stock"], before - 80000)
        self.assertTrue(os.path.getsize(db.backup("test")) > 0)

    def test_galla_expenses_alerts(self):
        with db.tx(write=True) as c:
            if not c.execute("SELECT 1 FROM users WHERE name='Malik'").fetchone():
                server.add_user(c, "Malik", "1234", "owner")
                c.execute("UPDATE settings SET value='27ABCDE1234F1Z5' WHERE key='gstin'")
        login = self.call("login", {"name": "Malik", "pin": "1234"})
        T = login["token"]
        post = lambda p, b, s=200, t=None: self.call(p, b, t or T, s)
        get = lambda p, s=200, t=None: self.call(p, None, t or T, s)
        post("user", {"name": "Sonu", "pin": "7777", "role": "cashier"})
        C = self.call("login", {"name": "Sonu", "pin": "7777"})["token"]
        item = post("item", {"name": "Doodh", "price": "30", "min_stock": "5", "opening_stock": "6"})["id"]
        post("shift/open", {"opening": 500}, t=C)
        post("shift/open", {"opening": 1}, 400, C)
        post("sale", {"request_id": "g1", "cash": 90, "lines": [{"item_id": item, "qty": 3, "price": 30}]}, t=C)
        post("expense", {"amount": 40, "category": "refreshments", "mode": "cash"}, t=C)
        post("expense", {"amount": 100, "category": "electricity", "mode": "upi"}, t=C)
        self.assertEqual(get("shift", t=C)["current"]["cash"]["expected"], 55000)
        self.assertEqual(post("shift/close", {"counted": 540}, t=C)["difference"], -1000)
        self.assertIn("register difference", [a["action"] for a in get("audit")])
        get("audit", 403, C)
        get("dashboard", 403, C)
        r = next(x for x in get("reorder") if x["name"] == "Doodh")
        self.assertEqual((r["stock"], r["order"] > 0), (3000, True))
        sup = post("supplier", {"name": "Dairy"})["id"]
        post("purchase", {"supplier_id": sup, "lines": [{"item_id": item, "qty": 5, "cost": 25, "expiry": "2020-01-01"}]})
        lot = get("expiring")[0]
        self.assertEqual(lot["name"], "Doodh")
        post("expiry/clear", {"id": lot["id"]})
        self.assertEqual(get("expiring"), [])
        post("settings", {"upi_id": "galat"}, 400)
        self.assertGreaterEqual(get("dashboard")["today"], 9000)
        self.assertGreaterEqual(get("report")["expenses"], 14000)

    def test_barcode_offers_points_stocktake(self):
        with db.tx(write=True) as c:
            if not c.execute("SELECT 1 FROM users WHERE name='Malik'").fetchone():
                server.add_user(c, "Malik", "1234", "owner")
                c.execute("UPDATE settings SET value='27ABCDE1234F1Z5' WHERE key='gstin'")
        T = self.call("login", {"name": "Malik", "pin": "1234"})["token"]
        post = lambda p, b, s=200: self.call(p, b, T, s)
        get = lambda p: self.call(p, None, T)
        item = post("item", {"name": "Soap", "price": "40", "mrp": "45", "bulk_qty": 6, "bulk_price": "35",
                             "offer_price": "38", "category": "Personal care", "opening_stock": 100})
        code = item["barcode"]
        self.assertEqual((len(code), code[0], code[-1]), (13, "2", more.ean13_check(code[:12])))
        self.assertEqual(more.ean13_check("400638133393"), "1")  # published EAN-13 example
        post("item", {"name": "Bad", "price": "10", "offer_price": "11"}, 400)
        row = next(i for i in get("items") if i["id"] == item["id"])
        self.assertEqual([more.best_price(row, q) for q in (1000, 6000)], [3800, 3500])

        post("settings", {"loyalty_per100": "2", "point_value": "1"})
        cust = post("customer", {"name": "Meena"})["id"]
        sell = lambda rid, qty, price, total, **kw: post("sale", {
            "request_id": rid, "customer_id": cust, "upi": total, "pay_ref": "TXN1",
            "lines": [{"item_id": item["id"], "qty": qty, "price": price}], **kw})
        first = sell("p1", 10, 35, 350)
        self.assertEqual((first["points_earned"], first["customer_points"]), (6, 6))
        post("sale", {"request_id": "p2", "customer_id": cust, "cash": 0, "redeem_points": 99,
                      "lines": [{"item_id": item["id"], "qty": 1, "price": 38}]}, 400)
        second = sell("p3", 1, 38, 32, redeem_points=6)
        self.assertEqual((second["total"], second["customer_points"]), (3200, 0))
        post("return", {"sale_id": second["id"], "qty": {second["lines"][0]["id"]: 1}, "reason": "x"})
        self.assertEqual(get(f"loyalty?id={cust}")["points"], 6)
        post("return", {"sale_id": first["id"], "qty": {first["lines"][0]["id"]: 5}, "reason": "x"})
        self.assertEqual(get(f"loyalty?id={cust}")["points"], 3)
        post("return", {"sale_id": first["id"], "qty": {first["lines"][0]["id"]: 5}, "reason": "x"})
        self.assertEqual(get(f"loyalty?id={cust}")["points"], 0)

        self.assertEqual(post("stocktake", {"counts": {item["id"]: 90}})["changed"], 1)
        self.assertEqual(next(i for i in get("items") if i["id"] == item["id"])["stock"], 90000)
        self.assertIn("Personal care", [x["name"] for x in get("analytics")["categories"]])
        self.assertTrue(any("TXN1" in e["ref"] for e in get("daybook")["entries"]))
        self.assertEqual(get(f"customer/profile?id={cust}")["stats"]["spent"], 0)
        post("settings", {"loyalty_per100": "0"})


if __name__ == "__main__":
    unittest.main()
