"""Generate golden vectors from the Python app (the specification) for the PHP parity tests.

Run from the repository root:
    python -I backend/tests/fixtures/make_golden.py

It uses a temporary data folder and never touches data/pos.db.
"""
import json
import os
import random
import sys
import tempfile
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
os.environ["POS_DATA"] = tempfile.mkdtemp()
sys.path.insert(0, ROOT)

import db  # noqa: E402
import logic  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "golden.json")
rng = random.Random(20261216)
RATES = [0, 0.25, 3, 5, 12, 18, 28, 40]


def split_tax_vectors():
    out = []
    amounts = list(range(0, 400)) + [rng.randint(1, 5_000_000) for _ in range(1500)]
    for a in amounts:
        for r in RATES:
            t, c, s = logic.split_tax(a, r)
            out.append([a, r, t, c])
    return out


def ean_vectors():
    out = []
    for _ in range(200):
        body = "".join(str(rng.randint(0, 9)) for _ in range(12))
        out.append([body, logic.ean13_check(body)])
    return out


def fy_vectors():
    days = ["2026-03-31", "2026-04-01", "2026-12-16", "2027-01-01", "2030-04-01", "2099-03-31", "2099-04-01"]
    return [[d, logic.fy_code(date.fromisoformat(d))] for d in days]


def best_price_vectors():
    out = []
    today = "2026-12-16"
    for _ in range(300):
        price = rng.randint(100, 50000)
        item = {
            "price": price,
            "offer_price": rng.choice([0, rng.randint(50, price)]),
            "offer_from": rng.choice(["", "2026-12-01", "2026-12-16", "2026-12-17"]),
            "offer_to": rng.choice(["", "2026-12-15", "2026-12-16", "2027-01-31"]),
            "bulk_qty": rng.choice([0, 6000, 12000, 2500]),
            "bulk_price": rng.choice([0, rng.randint(50, price)]),
        }
        qty = rng.choice([1000, 2500, 6000, 12000, 500])
        out.append({"item": item, "qty": qty, "today": today, "price": logic.best_price(item, qty, today)})
    return out


def bills(scheme):
    """Random bills and partial returns run through the real Python logic."""
    db.init()
    owner = {"id": 1, "role": "owner"}
    with db.tx(write=True) as c:
        c.execute("DELETE FROM settings")
        for k, v in db.DEFAULT_SETTINGS.items():
            c.execute("INSERT INTO settings VALUES(?,?)", (k, v))
        if not c.execute("SELECT 1 FROM users").fetchone():
            c.execute("INSERT INTO users(id,name,role,salt,pin_hash) VALUES(1,'o','owner','00','x')")
        c.execute("UPDATE settings SET value=? WHERE key='scheme'", (scheme,))
        c.execute("UPDATE settings SET value='27ABCDE1234F1Z5' WHERE key='gstin'")
        c.execute("UPDATE settings SET value='0' WHERE key='loyalty_per100'")
    items = []
    with db.tx(write=True) as c:
        for n in range(25):
            price = rng.randint(100, 99999)
            unit = rng.choice(["pcs", "kg", "ltr", "pkt"])
            d = {"name": f"{scheme} item {n}", "price": f"{price / 100:.2f}", "mrp": f"{(price + rng.choice([0, 0, 500])) / 100:.2f}",
                 "cost": f"{rng.randint(50, price) / 100:.2f}", "gst_rate": rng.choice(RATES), "unit": unit,
                 "hsn": "1905", "opening_stock": "100000"}
            r = logic.item_save(c, owner, d)
            it = dict(c.execute("SELECT * FROM items WHERE id=?", (r["id"],)).fetchone())
            items.append({"key": n, "name": it["name"], "unit": it["unit"], "gst_rate": it["gst_rate"], "mrp": it["mrp"],
                          "price": it["price"], "cost": it["cost"], "py_id": it["id"]})
        cust = logic.customer_save(c, owner, {"name": f"{scheme} cust", "opening": "0"})["id"]
    cases = []
    for b in range(120):
        lines = []
        for _ in range(rng.randint(1, 6)):
            it = rng.choice(items)
            loose = it["unit"] in ("kg", "ltr")
            qty = rng.randint(1, 5000) if loose else rng.randint(1, 12) * 1000
            price = rng.randint(max(1, it["price"] - 300), it["price"])
            lines.append({"key": it["key"], "qty": qty, "price": price})
        subtotal = sum(logic.half_up(x["qty"] * x["price"], 1000) for x in lines)
        discount = rng.choice([0, 0, 0, rng.randint(0, subtotal // 3)])
        discount -= discount % 1  # paise
        net = subtotal - discount
        total = logic.half_up(net, 100) * 100
        credit = rng.choice([0, 0, min(total, rng.randint(0, total))]) // 100 * 100
        cash = total - credit
        req = {"request_id": f"{scheme}-{b}", "discount": f"{discount / 100:.2f}", "cash": f"{cash / 100:.2f}",
               "credit": f"{credit / 100:.2f}", "customer_id": cust if credit else "",
               "lines": [{"item_id": items[x["key"]]["py_id"], "qty": x["qty"] / 1000, "price": f"{x['price'] / 100:.2f}"}
                         for x in lines]}
        with db.tx(write=True) as c:
            s = logic.sale_create(c, owner, req)
        case = {"lines": lines, "discount": discount, "cash": cash, "credit": credit,
                "sale": {k: s[k] for k in ("subtotal", "discount", "roundoff", "total", "taxable", "cgst", "sgst")},
                "sale_lines": [{k: ln[k] for k in ("amount", "taxable", "cgst", "sgst")} for ln in s["lines"]],
                "returns": []}
        # up to two partial returns, then sometimes the rest
        for step in range(rng.randint(0, 3)):
            with db.tx() as c:
                fresh = logic.sale_get(c, owner, {"id": s["id"]})
            want = {}
            for i, ln in enumerate(fresh["lines"]):
                left = ln["qty"] - ln["returned"]
                if left and rng.random() < 0.6:
                    q = left if step == 2 else rng.randint(1, left)
                    if ln["unit"] not in ("kg", "ltr") and q % 1000:
                        q = max(1000, q // 1000 * 1000) if left >= 1000 else left
                    want[i] = min(q, left)
            if not want:
                continue
            with db.tx(write=True) as c:
                r = logic.sale_return(c, owner, {"sale_id": s["id"], "reason": "test", "refund_mode": "cash",
                                                 "qty": {fresh["lines"][i]["id"]: q / 1000 for i, q in want.items()}})
                ret = dict(c.execute("SELECT * FROM returns WHERE note_no=?", (r["note_no"],)).fetchone())
                rl = [dict(x) for x in c.execute("SELECT * FROM return_lines WHERE return_id=? ORDER BY id", (ret["id"],))]
            case["returns"].append({"qty": {str(i): q for i, q in want.items()},
                                    "result": {k: r[k] for k in ("total", "cash", "upi", "credit")},
                                    "taxable": ret["taxable"], "cgst": ret["cgst"],
                                    "lines": [{k: x[k] for k in ("qty", "amount", "taxable", "cgst", "cost")} for x in rl]})
        cases.append(case)
    return {"scheme": scheme, "items": items, "cases": cases}


if __name__ == "__main__":
    data = {"split_tax": split_tax_vectors(), "ean13": ean_vectors(), "fy": fy_vectors(),
            "best_price": best_price_vectors(), "bills": [bills("regular"), bills("composition")]}
    with open(OUT, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print("wrote", OUT, sum(len(b["cases"]) for b in data["bills"]), "bills")
