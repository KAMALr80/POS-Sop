"""Build tests/fixtures/v1_sample.db with the real version 1 code, for ImportSqliteTest.

    python -I backend/tests/fixtures/make_v1_sample.py
"""
import json
import os
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
os.environ["POS_DATA"] = tempfile.mkdtemp()
sys.path.insert(0, ROOT)

import db  # noqa: E402
import features  # noqa: E402
import logic  # noqa: E402
import server  # noqa: E402

db.init()
with db.tx(write=True) as c:
    owner = {"id": server.add_user(c, "Malik", "1234", "owner"), "role": "owner"}
    cashier = {"id": server.add_user(c, "Raju", "5555", "cashier"), "role": "cashier"}
    logic.settings_save(c, owner, {"gstin": "27ABCDE1234F1Z5", "shop_name": "Sharma Kirana", "loyalty_per100": "2",
                                   "upi_id": "sharma@upi"})
    a = logic.item_save(c, owner, {"name": "Biscuit", "price": "10", "mrp": "10", "cost": "8", "gst_rate": 18,
                                   "hsn": "1905", "opening_stock": "100", "offer_price": "9", "offer_from": "2026-01-01",
                                   "category": "Snacks", "brand": "Parle"})["id"]
    b = logic.item_save(c, owner, {"name": "Cheeni", "unit": "kg", "price": "44.50", "opening_stock": "50"})["id"]
    cust = logic.customer_save(c, owner, {"name": "Ramesh", "phone": "9876543210", "opening": "50"})["id"]
    sup = logic.supplier_save(c, owner, {"name": "Gupta Traders", "opening": "100"})["id"]
    logic.purchase_create(c, owner, {"supplier_id": sup, "bill_no": "G1", "paid": "100",
                                     "lines": [{"item_id": a, "qty": 20, "cost": "8.5", "expiry": "2027-01-31"}]})
with db.tx(write=True) as c:
    s1 = logic.sale_create(c, cashier, {"request_id": "v1-a", "customer_id": cust, "lines": [
        {"item_id": a, "qty": 30, "price": "10"}, {"item_id": b, "qty": 1.25, "price": "44.50"}],
        "cash": "256", "credit": "100", "counter": "Counter 2"})
with db.tx(write=True) as c:
    s2 = logic.sale_create(c, owner, {"request_id": "v1-b", "lines": [{"item_id": a, "qty": 1, "price": "10"}], "upi": "10",
                                      "pay_ref": "UPI123"})
with db.tx(write=True) as c:
    logic.sale_return(c, owner, {"sale_id": s1["id"], "qty": {s1["lines"][0]["id"]: 10}, "reason": "damaged"})
    features.shift_open(c, cashier, {"opening": "500"})
    features.expense_add(c, cashier, {"amount": "40", "category": "refreshments"})
    logic.held_save(c, cashier, {"label": "Counter 1 · ₹89.00", "data": {
        "lines": [{"item_id": b, "name": "Cheeni", "unit": "kg", "mrp": 0, "price": 44.5, "qty": 2}],
        "discount": "", "customer_id": "", "rid": "abc"}})

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "v1_sample.db")
src = db.connect()
dst = __import__("sqlite3").connect(out)
src.backup(dst)
dst.close()
src.close()
print(json.dumps({"bills": [s1["invoice_no"], s2["invoice_no"]], "written": out}))
