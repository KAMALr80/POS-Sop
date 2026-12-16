"""Business logic. Every function takes (db_connection, user, data)."""
import hashlib
import json
import math
import re
from datetime import date, datetime

from db import now


class Err(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


# ---------- small helpers ----------
def num(v, name="value", lo=0.0, hi=1e8):
    try:
        x = float(v if v not in (None, "") else 0)
    except (TypeError, ValueError):
        raise Err(f"{name}: not a valid number")
    if not math.isfinite(x) or x < lo or x > hi:
        raise Err(f"{name}: must be between {lo:g} and {hi:g}")
    return x


def paise(v, name="amount", lo=0.0):
    return int(round(num(v, name, lo) * 100))


def milli(v, name="qty", lo=0.0):
    return int(round(num(v, name, lo, 1e6) * 1000))


def text(v, name="", required=False, limit=200):
    s = str(v if v is not None else "").strip()[:limit]
    if required and not s:
        raise Err(f"{name} is required")
    return s


def gstin(v):
    s = text(v).upper()
    if s and not re.fullmatch(r"\d{2}[A-Z0-9]{13}", s):
        raise Err("GSTIN must be 15 characters, e.g. 27ABCDE1234F1Z5")
    return s


def half_up(a, b):
    """a/b rounded to the nearest integer (a >= 0, b > 0)."""
    return (2 * a + b) // (2 * b)


def split_tax(amount, rate):
    """Prices include GST: back the tax out. CGST = SGST."""
    if rate <= 0:
        return amount, 0, 0
    half = int(amount * rate / (100 + rate) / 2 + 0.5)
    return amount - 2 * half, half, half


def fy_code(d=None):
    d = d or date.today()
    y = d.year if d.month >= 4 else d.year - 1
    return f"{y % 100:02d}{(y + 1) % 100:02d}"


def next_no(c, table, col, prefix):
    """Consecutive number within the financial year. Call only inside a write transaction."""
    head = f"{prefix}{fy_code()}/"
    r = c.execute(f"SELECT MAX(CAST(substr({col}, ?) AS INTEGER)) m FROM {table} WHERE {col} LIKE ?",
                  (len(head) + 1, head + "%")).fetchone()
    return f"{head}{(r['m'] or 0) + 1:06d}"


def settings(c):
    return {r["key"]: r["value"] for r in c.execute("SELECT * FROM settings")}


def rows(c, sql, args=()):
    return [dict(r) for r in c.execute(sql, args)]


def one(c, sql, args=(), missing="Record not found"):
    r = c.execute(sql, args).fetchone()
    if not r:
        raise Err(missing, 404)
    return dict(r)


def move(c, item_id, qty, reason, ref, user):
    c.execute("UPDATE items SET stock = stock + ? WHERE id=?", (qty, item_id))
    c.execute("INSERT INTO stock_moves(item_id,ts,qty,reason,ref,user_id) VALUES(?,?,?,?,?,?)",
              (item_id, now(), qty, reason, ref, user["id"]))


def ledger(c, table, party_col, party, kind, amount, mode, note, user):
    c.execute(f"INSERT INTO {table}({party_col},ts,kind,amount,mode,note,user_id) VALUES(?,?,?,?,?,?,?)",
              (party, now(), kind, amount, mode, note, user["id"]))


def balance(c, table, col, party):
    return c.execute(f"SELECT COALESCE(SUM(amount),0) b FROM {table} WHERE {col}=?", (party,)).fetchone()["b"]


def audit(c, user, action, detail):
    c.execute("INSERT INTO audit(ts,user_id,action,detail) VALUES(?,?,?,?)", (now(), user["id"], action, detail[:300]))


def day(v, name):
    s = text(v, limit=10)
    if s:
        try:
            datetime.strptime(s, "%Y-%m-%d")
        except ValueError:
            raise Err(f"{name}: invalid date")
    return s


# ---------- barcodes ----------
def ean13_check(first12):
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(first12))
    return str((10 - total % 10) % 10)


def new_barcode(c, item_id):
    """In-store EAN-13. Numbers starting with 2 are reserved for shops' own use."""
    for prefix in range(20, 30):
        body = f"{prefix}{item_id:010d}"
        code = body + ean13_check(body)
        if not c.execute("SELECT 1 FROM items WHERE barcode=?", (code,)).fetchone():
            return code
    raise Err("Could not generate a barcode")


# ---------- offers ----------
def best_price(item, qty, today=None):
    """Lowest price this item qualifies for. qty is in milli units. Mirrored in app.js bestPrice()."""
    today = today or date.today().isoformat()
    price = item["price"]
    if item["offer_price"] and (item["offer_from"] or today) <= today <= (item["offer_to"] or today):
        price = min(price, item["offer_price"])
    if item["bulk_qty"] and item["bulk_price"] and qty >= item["bulk_qty"]:
        price = min(price, item["bulk_price"])
    return price


# ---------- loyalty points ----------
def point_balance(c, customer_id):
    return c.execute("SELECT COALESCE(SUM(points),0) p FROM points WHERE customer_id=?", (customer_id,)).fetchone()["p"]


def add_points(c, customer_id, points, ref, ts):
    if points:
        c.execute("INSERT INTO points(customer_id,ts,points,ref) VALUES(?,?,?,?)", (customer_id, ts, points, ref))


# ---------- items ----------
def public_item(r, user):
    d = dict(r)
    if user["role"] != "owner":
        d.pop("cost", None)
    return d


def items_list(c, user, q):
    return [public_item(r, user) for r in c.execute("SELECT * FROM items WHERE active=1 ORDER BY name")]


def item_save(c, user, d):
    name = text(d.get("name"), "Item name", True)
    barcode = text(d.get("barcode"), limit=60) or None
    unit = d.get("unit") if d.get("unit") in ("pcs", "kg", "ltr", "pkt", "dozen", "mtr") else "pcs"
    hsn = text(d.get("hsn"), limit=8)
    if hsn and not hsn.isdigit():
        raise Err("HSN must be digits only")
    rate = num(d.get("gst_rate"), "GST %", 0, 100)
    mrp, price = paise(d.get("mrp"), "MRP"), paise(d.get("price"), "Selling price")
    if price <= 0:
        raise Err("Enter the selling price")
    if mrp and price > mrp:
        raise Err(f"{name}: selling price cannot exceed MRP")
    iid = int(d.get("id") or 0)
    if barcode:
        dup = c.execute("SELECT id,name,active FROM items WHERE barcode=? AND id<>?", (barcode, iid)).fetchone()
        if dup:
            raise Err(f"This barcode already belongs to '{dup['name']}'")
    offer, bulk = paise(d.get("offer_price"), "Offer price"), paise(d.get("bulk_price"), "Bulk price")
    bulk_qty = milli(d.get("bulk_qty"), "Bulk quantity")
    if offer > price or bulk > price:
        raise Err(f"{name}: offer and bulk prices cannot be above the selling price")
    offer_from, offer_to = (day(d.get(k), "Offer date") for k in ("offer_from", "offer_to"))
    if offer_from and offer_to and offer_from > offer_to:
        raise Err("Offer start date is after its end date")
    extra = (text(d.get("category"), limit=40), text(d.get("brand"), limit=40), offer, offer_from, offer_to,
             bulk_qty, bulk)
    vals = (name, barcode, unit, hsn, rate, mrp, price, milli(d.get("min_stock"), "Min stock"))
    if iid:
        old = one(c, "SELECT price,mrp FROM items WHERE id=?", (iid,))
        if (old["price"], old["mrp"]) != (price, mrp):
            audit(c, user, "price changed", f"{name}: ₹{old['price'] / 100:.2f} to ₹{price / 100:.2f}, MRP ₹{mrp / 100:.2f}")
        c.execute("UPDATE items SET name=?,barcode=?,unit=?,hsn=?,gst_rate=?,mrp=?,price=?,min_stock=? WHERE id=?",
                  vals + (iid,))
        if d.get("cost") not in (None, ""):
            c.execute("UPDATE items SET cost=? WHERE id=?", (paise(d["cost"], "Cost"), iid))
    else:
        iid = c.execute("INSERT INTO items(name,barcode,unit,hsn,gst_rate,mrp,price,min_stock,cost)"
                        " VALUES(?,?,?,?,?,?,?,?,?)", vals + (paise(d.get("cost"), "Cost"),)).lastrowid
        opening = milli(d.get("opening_stock"), "Opening stock")
        if opening:
            move(c, iid, opening, "opening", "", user)
    c.execute("UPDATE items SET category=?,brand=?,offer_price=?,offer_from=?,offer_to=?,bulk_qty=?,bulk_price=?"
              " WHERE id=?", extra + (iid,))
    if not barcode:
        barcode = new_barcode(c, iid)
        c.execute("UPDATE items SET barcode=? WHERE id=?", (barcode, iid))
    return {"id": iid, "barcode": barcode}


def item_delete(c, user, d):
    # Hidden rather than deleted so history survives; the barcode becomes free.
    it = one(c, "SELECT * FROM items WHERE id=?", (int(d.get("id") or 0),))
    c.execute("UPDATE items SET active=0, barcode=NULL WHERE id=?", (it["id"],))
    audit(c, user, "item removed", it["name"])
    return {"ok": True}


def items_import(c, user, d):
    """CSV rows (dicts). Update when barcode or name matches, else create."""
    done = 0
    for n, row in enumerate(d.get("rows") or [], start=2):
        if not isinstance(row, dict):
            raise Err("Invalid CSV")
        bc, name = text(row.get("barcode")), text(row.get("name"))
        old = None
        if bc:
            old = c.execute("SELECT * FROM items WHERE barcode=?", (bc,)).fetchone()
        if not old and name:
            old = c.execute("SELECT * FROM items WHERE name=? COLLATE NOCASE AND active=1", (name,)).fetchone()
        data = {}
        if old:  # blank columns keep the old value
            data = dict(id=old["id"], name=old["name"], barcode=old["barcode"], unit=old["unit"], hsn=old["hsn"],
                        gst_rate=old["gst_rate"], mrp=old["mrp"] / 100, price=old["price"] / 100,
                        min_stock=old["min_stock"] / 1000, category=old["category"], brand=old["brand"],
                        offer_price=old["offer_price"] / 100, offer_from=old["offer_from"], offer_to=old["offer_to"],
                        bulk_qty=old["bulk_qty"] / 1000, bulk_price=old["bulk_price"] / 100)
        data.update({k: v for k, v in row.items() if k != "id" and str(v).strip() != ""})
        try:
            item_save(c, user, data)
        except Err as e:
            raise Err(f"CSV line {n}: {e}. Nothing was imported.")
        done += 1
    return {"count": done}


def stock_adjust(c, user, d):
    it = one(c, "SELECT * FROM items WHERE id=?", (int(d.get("item_id") or 0),))
    new = milli(d.get("new_stock"), "New stock")
    reason = text(d.get("reason"), "Reason", True)
    if new != it["stock"]:
        move(c, it["id"], new - it["stock"], "adjust: " + reason, "", user)
        audit(c, user, "stock changed", f"{it['name']}: {it['stock'] / 1000:g} to {new / 1000:g} ({reason})")
    return {"ok": True}


def stock_history(c, user, q):
    return rows(c, "SELECT m.ts,m.qty,m.reason,m.ref,u.name user FROM stock_moves m JOIN users u ON u.id=m.user_id"
                   " WHERE item_id=? ORDER BY m.id DESC LIMIT 100", (int(q.get("item_id") or 0),))


# ---------- billing ----------
def sale_create(c, user, d):
    rid = text(d.get("request_id"), "request_id", True, 64)
    keys = ("lines", "discount", "redeem_points", "customer_id", "cash", "upi", "card", "credit")
    digest = hashlib.sha256(json.dumps([d.get(k) for k in keys], sort_keys=True).encode()).hexdigest()
    old = c.execute("SELECT id,invoice_no,req_hash FROM sales WHERE request_id=?", (rid,)).fetchone()
    if old:  # network retry: never bill twice
        if old["req_hash"] != digest:
            raise Err(f"Bill {old['invoice_no']} was already created for this cart. Check 'Bills', "
                      "then press Clear and bill only the remaining goods.", 409)
        return sale_get(c, user, {"id": old["id"]})
    st = settings(c)
    lines, wanted = [], d.get("lines") or []
    if not wanted:
        raise Err("The bill is empty")
    if st["scheme"] == "regular" and not st["gstin"]:
        raise Err("Add the shop GSTIN in Settings first (or change the GST type)")
    used = {}
    for w in wanted:
        it = one(c, "SELECT * FROM items WHERE id=? AND active=1", (int(w.get("item_id") or 0),),
                 "Item was removed; delete it from the bill")
        qty = milli(w.get("qty"), it["name"] + " qty", 0.001)
        price = paise(w.get("price"), "Rate")
        if it["mrp"] and price > it["mrp"]:
            raise Err(f"{it['name']}: rate cannot exceed MRP")
        used[it["id"]] = used.get(it["id"], 0) + qty
        if st["block_negative_stock"] == "1" and used[it["id"]] > it["stock"]:
            raise Err(f"{it['name']}: only {it['stock'] / 1000:g} in stock")
        lines.append(dict(it=it, qty=qty, price=price, gross=half_up(qty * price, 1000)))
    subtotal = sum(x["gross"] for x in lines)
    discount = paise(d.get("discount"), "Discount")
    manual_discount = discount
    redeem = int(num(d.get("redeem_points"), "Points to redeem", 0, 1e7))
    if redeem:
        if not d.get("customer_id") or redeem > point_balance(c, int(d["customer_id"])):
            raise Err("The customer does not have that many points")
        discount += redeem * paise(st["point_value"], "Point value")
    if discount > subtotal:
        raise Err("Discount is more than the bill")
    # spread the discount over lines in proportion so GST stays correct
    left_disc, left_gross = discount, subtotal
    for x in lines:
        share = half_up(left_disc * x["gross"], left_gross) if left_gross else 0
        left_disc -= share
        left_gross -= x["gross"]
        x["amount"] = x["gross"] - share
        rate = x["it"]["gst_rate"] if st["scheme"] == "regular" else 0
        x["rate"] = rate
        x["taxable"], x["cgst"], x["sgst"] = split_tax(x["amount"], rate)
    net = subtotal - discount
    total = half_up(net, 100) * 100
    cash, upi, card, credit = (paise(d.get(k), k) for k in ("cash", "upi", "card", "credit"))
    if cash + upi + card + credit != total:
        raise Err(f"Payments do not add up to the bill total ₹{total / 100:.2f}. Check the bill again.")
    cust = None
    if d.get("customer_id"):
        cust = one(c, "SELECT * FROM customers WHERE id=?", (int(d["customer_id"]),), "Customer not found")
    if credit:
        if not cust:
            raise Err("Select a customer for credit")
        if cust["credit_limit"] and balance(c, "cust_ledger", "customer_id", cust["id"]) + credit > cust["credit_limit"]:
            raise Err(f"This would exceed {cust['name']}'s credit limit of ₹{cust['credit_limit'] / 100:.0f}")
    inv = next_no(c, "sales", "invoice_no", "")
    sid = c.execute(
        "INSERT INTO sales(invoice_no,request_id,req_hash,ts,user_id,counter,scheme,customer_id,cust_name,cust_gstin,subtotal,"
        "discount,roundoff,total,taxable,cgst,sgst,cash,upi,card,credit) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (inv, rid, digest, now(), user["id"], text(d.get("counter"), limit=20) or "Counter 1", st["scheme"],
         cust["id"] if cust else None, cust["name"] if cust else "", cust["gstin"] if cust else "",
         subtotal, discount, total - net, total, sum(x["taxable"] for x in lines), sum(x["cgst"] for x in lines),
         sum(x["sgst"] for x in lines), cash, upi, card, credit)).lastrowid
    for x in lines:
        it = x["it"]
        cost = half_up(x["qty"] * it["cost"], 1000)
        if st["scheme"] == "regular":  # input credit applies, so cost excludes GST
            cost = split_tax(cost, it["gst_rate"])[0]
        c.execute("INSERT INTO sale_lines(sale_id,item_id,name,hsn,unit,qty,price,mrp,amount,gst_rate,taxable,cgst,"
                  "sgst,cost) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                  (sid, it["id"], it["name"], it["hsn"], it["unit"], x["qty"], x["price"], it["mrp"], x["amount"],
                   x["rate"], x["taxable"], x["cgst"], x["sgst"], cost))
        move(c, it["id"], -x["qty"], "sale", inv, user)
        allowed = best_price(it, used[it["id"]])
        if x["price"] < allowed:
            audit(c, user, "sold below price",
                  f"{inv} {it['name']}: ₹{allowed / 100:.2f} sold at ₹{x['price'] / 100:.2f}")
    if manual_discount:
        audit(c, user, "discount", f"{inv}: ₹{manual_discount / 100:.2f}")
    earned = int(total // 10000 * float(st["loyalty_per100"] or 0)) if cust else 0
    ref = text(d.get("pay_ref"), limit=40) if upi or card else ""
    c.execute("UPDATE sales SET points_earned=?, points_redeemed=?, pay_ref=? WHERE id=?", (earned, redeem, ref, sid))
    if cust:
        add_points(c, cust["id"], -redeem, inv, now())
        add_points(c, cust["id"], earned, inv, now())
    if credit:
        ledger(c, "cust_ledger", "customer_id", cust["id"], "bill", credit, "", inv, user)
    return sale_get(c, user, {"id": sid})


def sale_get(c, user, q):
    if q.get("invoice_no"):
        s = one(c, "SELECT id FROM sales WHERE invoice_no=?", (q["invoice_no"],), "Bill not found")
        q = {"id": s["id"]}
    s = one(c, "SELECT s.*, u.name cashier FROM sales s JOIN users u ON u.id=s.user_id WHERE s.id=?",
            (int(q.get("id") or 0),), "Bill not found")
    s["lines"] = rows(c, "SELECT l.id,l.name,l.hsn,l.unit,l.qty,l.price,l.mrp,l.amount,l.gst_rate,l.taxable,l.cgst,"
                         "l.sgst, COALESCE((SELECT SUM(qty) FROM return_lines r WHERE r.sale_line_id=l.id),0) returned"
                         " FROM sale_lines l WHERE sale_id=?", (s["id"],))
    s["returns"] = rows(c, "SELECT note_no,ts,total,reason FROM returns WHERE sale_id=?", (s["id"],))
    s["shop"] = settings(c)
    s["customer_points"] = point_balance(c, s["customer_id"]) if s["customer_id"] else 0
    s["customer_balance"] = balance(c, "cust_ledger", "customer_id", s["customer_id"]) if s["customer_id"] else 0
    return s


def sales_list(c, user, q):
    frm, to = daterange(q)
    sql = ("SELECT s.id,s.invoice_no,s.ts,s.total,s.cust_name,s.counter,u.name cashier,s.cash,s.upi,s.card,s.credit,"
           "COALESCE((SELECT SUM(total) FROM returns r WHERE r.sale_id=s.id),0) returned "
           "FROM sales s JOIN users u ON u.id=s.user_id WHERE ")
    search = text(q.get("q"))
    if search:
        like = f"%{search}%"
        return rows(c, sql + "s.invoice_no LIKE ? OR s.cust_name LIKE ? ORDER BY s.id DESC LIMIT 200", (like, like))
    return rows(c, sql + "date(s.ts) BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 500", (frm, to))


def sale_return(c, user, d):
    s = one(c, "SELECT * FROM sales WHERE id=?", (int(d.get("sale_id") or 0),), "Bill not found")
    reason = text(d.get("reason"), "Reason", True)
    out = []
    lines = rows(c, "SELECT * FROM sale_lines WHERE sale_id=?", (s["id"],))
    asked = {int(k): milli(v, "Return qty") for k, v in (d.get("qty") or {}).items()}
    complete = True
    for ln in lines:
        done = c.execute("SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(amount),0) a, COALESCE(SUM(taxable),0) t,"
                         "COALESCE(SUM(cgst),0) g, COALESCE(SUM(cost),0) k FROM return_lines WHERE sale_line_id=?",
                         (ln["id"],)).fetchone()
        left = ln["qty"] - done["q"]
        q = asked.get(ln["id"], 0)
        if q > left:
            raise Err(f"{ln['name']}: only {left / 1000:g} can be returned")
        if q < left:
            complete = False
        if not q:
            continue
        if q == left:  # last part takes the whole remainder so no paisa is lost
            amt, tax, half, cost = ln["amount"] - done["a"], ln["taxable"] - done["t"], ln["cgst"] - done["g"], ln["cost"] - done["k"]
        else:
            amt = half_up(ln["amount"] * q, ln["qty"])
            _, half, _ = split_tax(amt, ln["gst_rate"])
            tax = amt - 2 * half
            cost = half_up(ln["cost"] * q, ln["qty"])
        out.append(dict(line=ln, qty=q, amount=amt, taxable=tax, half=half, cost=cost))
    if not out:
        raise Err("Enter the quantity being returned")
    already = c.execute("SELECT COALESCE(SUM(total),0) t FROM returns WHERE sale_id=?", (s["id"],)).fetchone()["t"]
    if complete:
        total = s["total"] - already
    else:
        total = min(half_up(sum(x["amount"] for x in out), 100) * 100, s["total"] - already)
    # reduce credit first, refund the rest
    credit = 0
    if s["customer_id"]:
        credit = max(0, min(total, balance(c, "cust_ledger", "customer_id", s["customer_id"])))
    rest = total - credit
    mode = "upi" if d.get("refund_mode") == "upi" else "cash"
    cash, upi = (0, rest) if mode == "upi" else (rest, 0)
    note = next_no(c, "returns", "note_no", "CN")
    rid = c.execute("INSERT INTO returns(note_no,sale_id,ts,user_id,reason,total,taxable,cgst,sgst,cash,upi,credit)"
                    " VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                    (note, s["id"], now(), user["id"], reason, total, sum(x["taxable"] for x in out),
                     sum(x["half"] for x in out), sum(x["half"] for x in out), cash, upi, credit)).lastrowid
    for x in out:
        c.execute("INSERT INTO return_lines(return_id,sale_line_id,qty,amount,taxable,cgst,sgst,cost)"
                  " VALUES(?,?,?,?,?,?,?,?)",
                  (rid, x["line"]["id"], x["qty"], x["amount"], x["taxable"], x["half"], x["half"], x["cost"]))
        move(c, x["line"]["item_id"], x["qty"], "return", note, user)
    if credit:
        ledger(c, "cust_ledger", "customer_id", s["customer_id"], "return", -credit, "", note, user)
    if s["customer_id"]:
        # take back earned points in proportion; give redeemed points back when the whole bill is returned
        taken = c.execute("SELECT COALESCE(-SUM(points),0) p FROM points WHERE ref LIKE ?",
                          (f"% of {s['invoice_no']}",)).fetchone()["p"]
        due = s["points_earned"] if complete else s["points_earned"] * (already + total) // max(s["total"], 1)
        add_points(c, s["customer_id"], -(due - taken), f"{note} of {s['invoice_no']}", now())
        if complete:
            add_points(c, s["customer_id"], s["points_redeemed"], f"{note} restore", now())
    audit(c, user, "return", f"{note} (bill {s['invoice_no']}) ₹{total / 100:.2f}: {reason}")
    return {"note_no": note, "total": total, "cash": cash, "upi": upi, "credit": credit}


# ---------- held bills (can be resumed from any counter) ----------
def held_list(c, user, q):
    return rows(c, "SELECT * FROM held ORDER BY id")


def held_save(c, user, d):
    data = json.dumps(d.get("data") or {})
    if len(data) > 100_000:
        raise Err("Bill is too large")
    c.execute("INSERT INTO held(ts,label,data) VALUES(?,?,?)", (now(), text(d.get("label")) or "Hold", data))
    return {"ok": True}


def held_take(c, user, d):
    r = one(c, "SELECT * FROM held WHERE id=?", (int(d.get("id") or 0),), "Another counter already opened this bill")
    c.execute("DELETE FROM held WHERE id=?", (r["id"],))
    return {"data": json.loads(r["data"])}


# ---------- customers / suppliers ----------
def customers_list(c, user, q):
    return rows(c, "SELECT c.*, COALESCE(SUM(l.amount),0) balance, MAX(l.ts) last FROM customers c"
                   " LEFT JOIN cust_ledger l ON l.customer_id=c.id GROUP BY c.id ORDER BY c.name")


def customer_save(c, user, d):
    vals = (text(d.get("name"), "Name", True), text(d.get("phone"), limit=15), gstin(d.get("gstin")),
            text(d.get("address")))
    cid = int(d.get("id") or 0)
    owner = user["role"] == "owner"
    if cid:
        c.execute("UPDATE customers SET name=?,phone=?,gstin=?,address=? WHERE id=?", vals + (cid,))
    else:
        cid = c.execute("INSERT INTO customers(name,phone,gstin,address) VALUES(?,?,?,?)", vals).lastrowid
        opening = paise(d.get("opening"), "Opening credit")
        if opening:
            if not owner:
                raise Err("Only the owner can set opening credit", 403)
            ledger(c, "cust_ledger", "customer_id", cid, "opening", opening, "", "", user)
    if owner and d.get("credit_limit") is not None:
        c.execute("UPDATE customers SET credit_limit=? WHERE id=?", (paise(d.get("credit_limit"), "Limit"), cid))
    return {"id": cid}


def customer_ledger(c, user, q):
    cid = int(q.get("id") or 0)
    return rows(c, "SELECT l.*, u.name user FROM cust_ledger l JOIN users u ON u.id=l.user_id"
                   " WHERE customer_id=? ORDER BY l.id", (cid,))


def customer_pay(c, user, d):
    cust = one(c, "SELECT * FROM customers WHERE id=?", (int(d.get("id") or 0),))
    amt = paise(d.get("amount"), "Amount", 0.01)
    mode = d.get("mode") if d.get("mode") in ("cash", "upi", "card") else "cash"
    ledger(c, "cust_ledger", "customer_id", cust["id"], "payment", -amt, mode, text(d.get("note")), user)
    return {"balance": balance(c, "cust_ledger", "customer_id", cust["id"])}


def suppliers_list(c, user, q):
    return rows(c, "SELECT s.*, COALESCE(SUM(l.amount),0) balance FROM suppliers s"
                   " LEFT JOIN sup_ledger l ON l.supplier_id=s.id GROUP BY s.id ORDER BY s.name")


def supplier_save(c, user, d):
    vals = (text(d.get("name"), "Name", True), text(d.get("phone"), limit=15), gstin(d.get("gstin")),
            text(d.get("address")))
    sid = int(d.get("id") or 0)
    if sid:
        c.execute("UPDATE suppliers SET name=?,phone=?,gstin=?,address=? WHERE id=?", vals + (sid,))
    else:
        sid = c.execute("INSERT INTO suppliers(name,phone,gstin,address) VALUES(?,?,?,?)", vals).lastrowid
        opening = paise(d.get("opening"), "Opening balance")
        if opening:
            ledger(c, "sup_ledger", "supplier_id", sid, "opening", opening, "", "", user)
    return {"id": sid}


def supplier_ledger(c, user, q):
    return rows(c, "SELECT l.*, u.name user FROM sup_ledger l JOIN users u ON u.id=l.user_id"
                   " WHERE supplier_id=? ORDER BY l.id", (int(q.get("id") or 0),))


def supplier_pay(c, user, d):
    s = one(c, "SELECT * FROM suppliers WHERE id=?", (int(d.get("id") or 0),))
    amt = paise(d.get("amount"), "Amount", 0.01)
    mode = d.get("mode") if d.get("mode") in ("cash", "upi", "bank") else "cash"
    ledger(c, "sup_ledger", "supplier_id", s["id"], "payment", -amt, mode, text(d.get("note")), user)
    return {"balance": balance(c, "sup_ledger", "supplier_id", s["id"])}


# ---------- purchases ----------
def purchase_create(c, user, d):
    sup = one(c, "SELECT * FROM suppliers WHERE id=?", (int(d.get("supplier_id") or 0),), "Select a supplier")
    wanted = d.get("lines") or []
    if not wanted:
        raise Err("Add at least one item")
    bill_no = text(d.get("bill_no"), limit=40)
    if bill_no and c.execute("SELECT 1 FROM purchases WHERE supplier_id=? AND bill_no=? AND cancelled=0",
                             (sup["id"], bill_no)).fetchone():
        raise Err(f"Supplier bill {bill_no} is already entered")
    lines = []
    for w in wanted:
        it = one(c, "SELECT * FROM items WHERE id=?", (int(w.get("item_id") or 0),))
        qty = milli(w.get("qty"), it["name"] + " qty", 0.001)
        cost = paise(w.get("cost"), "Rate")
        price = paise(w.get("price"), "Sale price") if w.get("price") not in (None, "") else it["price"]
        mrp = paise(w.get("mrp"), "MRP") if w.get("mrp") not in (None, "") else it["mrp"]
        if mrp and price > mrp:
            raise Err(f"{it['name']}: sale price exceeds MRP")
        expiry = text(w.get("expiry"), limit=10)
        if expiry:
            try:
                datetime.strptime(expiry, "%Y-%m-%d")
            except ValueError:
                raise Err(f"{it['name']}: invalid expiry date")
        lines.append((it["id"], qty, cost, half_up(qty * cost, 1000), price, mrp, expiry))
    total = half_up(sum(x[3] for x in lines), 100) * 100
    paid = paise(d.get("paid"), "Paid")
    if paid > total:
        raise Err("Paid amount is more than the bill")
    mode = d.get("mode") if d.get("mode") in ("cash", "upi", "bank") else "cash"
    pid = c.execute("INSERT INTO purchases(supplier_id,bill_no,ts,user_id,total,paid,mode) VALUES(?,?,?,?,?,?,?)",
                    (sup["id"], bill_no, now(), user["id"], total, paid, mode)).lastrowid
    for iid, qty, cost, amt, price, mrp, expiry in lines:
        it = one(c, "SELECT * FROM items WHERE id=?", (iid,))
        have = max(it["stock"], 0)
        avg = half_up(have * it["cost"] + qty * cost, have + qty)  # weighted average
        c.execute("UPDATE items SET cost=?, price=?, mrp=? WHERE id=?", (avg, price, mrp, iid))
        c.execute("INSERT INTO purchase_lines(purchase_id,item_id,qty,cost,amount,gst_rate,expiry) VALUES(?,?,?,?,?,?,?)",
                  (pid, iid, qty, cost, amt, it["gst_rate"], expiry))
        move(c, iid, qty, "purchase", bill_no or f"P{pid}", user)
    ledger(c, "sup_ledger", "supplier_id", sup["id"], "purchase", total, "", bill_no or f"P{pid}", user)
    if paid:
        ledger(c, "sup_ledger", "supplier_id", sup["id"], "payment", -paid, mode, bill_no or f"P{pid}", user)
    return {"id": pid, "total": total}


def purchases_list(c, user, q):
    out = rows(c, "SELECT p.*, s.name supplier FROM purchases p JOIN suppliers s ON s.id=p.supplier_id"
                  " ORDER BY p.id DESC LIMIT 200")
    for p in out:
        p["lines"] = rows(c, "SELECT i.name,i.unit,l.qty,l.cost,l.amount FROM purchase_lines l"
                             " JOIN items i ON i.id=l.item_id WHERE purchase_id=?", (p["id"],))
    return out


def purchase_cancel(c, user, d):
    p = one(c, "SELECT * FROM purchases WHERE id=? AND cancelled=0", (int(d.get("id") or 0),),
            "This entry is already cancelled")
    ref = p["bill_no"] or f"P{p['id']}"
    for ln in rows(c, "SELECT * FROM purchase_lines WHERE purchase_id=?", (p["id"],)):
        move(c, ln["item_id"], -ln["qty"], "purchase cancel", ref, user)
    # money already paid stays with the supplier as an advance
    ledger(c, "sup_ledger", "supplier_id", p["supplier_id"], "cancel", -p["total"], "", ref, user)
    c.execute("UPDATE purchases SET cancelled=1 WHERE id=?", (p["id"],))
    audit(c, user, "purchase cancel", f"{ref} ₹{p['total'] / 100:.2f}")
    return {"ok": True}


# ---------- reports ----------
def daterange(q):
    today = date.today().isoformat()
    out = []
    for k in ("from", "to"):
        v = q.get(k) or today
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except ValueError:
            raise Err("Invalid date")
        out.append(v)
    return out


def report(c, user, q):
    frm, to = daterange(q)
    r = (frm, to)
    w = "date(ts) BETWEEN ? AND ?"
    s = one(c, f"SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(discount),0) discount,"
               f" COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi, COALESCE(SUM(card),0) card,"
               f" COALESCE(SUM(credit),0) credit, COALESCE(SUM(taxable),0) taxable, COALESCE(SUM(cgst),0) cgst,"
               f" COALESCE(SUM(sgst),0) sgst FROM sales WHERE {w}", r)
    ret = one(c, f"SELECT COALESCE(SUM(total),0) total, COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi,"
                 f" COALESCE(SUM(credit),0) credit, COALESCE(SUM(taxable),0) taxable, COALESCE(SUM(cgst),0) cgst,"
                 f" COALESCE(SUM(sgst),0) sgst FROM returns WHERE {w}", r)
    collected = {x["mode"]: -x["a"] for x in rows(
        c, f"SELECT mode, SUM(amount) a FROM cust_ledger WHERE kind='payment' AND {w} GROUP BY mode", r)}
    paid_out = {x["mode"]: -x["a"] for x in rows(
        c, f"SELECT mode, SUM(amount) a FROM sup_ledger WHERE kind='payment' AND {w} GROUP BY mode", r)}
    # sales minus returns, at line level
    net = ("WITH x AS (SELECT l.item_id,l.name,l.hsn,l.unit,l.gst_rate,l.qty,l.amount,l.taxable,l.cgst,l.sgst,l.cost"
           " FROM sale_lines l JOIN sales s ON s.id=l.sale_id WHERE date(s.ts) BETWEEN ? AND ?"
           " UNION ALL SELECT l.item_id,l.name,l.hsn,l.unit,l.gst_rate,-rl.qty,-rl.amount,-rl.taxable,-rl.cgst,"
           " -rl.sgst,-rl.cost FROM return_lines rl JOIN returns t ON t.id=rl.return_id"
           " JOIN sale_lines l ON l.id=rl.sale_line_id WHERE date(t.ts) BETWEEN ? AND ?) ")
    r2 = r + r
    profit = one(c, net + "SELECT COALESCE(SUM(taxable-cost),0) p FROM x", r2)["p"]
    expenses = rows(c, f"SELECT category, mode, SUM(amount) amount FROM expenses WHERE deleted=0 AND {w}"
                       " GROUP BY category, mode", r)
    spent = sum(x["amount"] for x in expenses)
    cash_spent = sum(x["amount"] for x in expenses if x["mode"] == "cash")
    cols = "SUM(taxable) taxable, SUM(cgst) cgst, SUM(sgst) sgst, SUM(amount) amount"
    return {
        "from": frm, "to": to, "sales": s, "returns": ret,
        "collected": collected, "paid_out": paid_out, "profit": profit,
        "expenses": spent, "net_profit": profit - spent,
        "cash_in_hand": s["cash"] - ret["cash"] + collected.get("cash", 0) - paid_out.get("cash", 0) - cash_spent,
        "gst": rows(c, net + f"SELECT gst_rate, {cols} FROM x GROUP BY gst_rate ORDER BY gst_rate", r2),
        "hsn": rows(c, net + f"SELECT hsn, unit, gst_rate, SUM(qty) qty, {cols} FROM x GROUP BY hsn,unit,gst_rate"
                             " ORDER BY hsn", r2),
        "top": rows(c, net + "SELECT name, unit, SUM(qty) qty, SUM(amount) amount, SUM(taxable-cost) profit FROM x"
                             " GROUP BY item_id ORDER BY amount DESC LIMIT 20", r2),
        "cashiers": rows(c, f"SELECT u.name, s.counter, COUNT(*) bills, SUM(s.total) total, SUM(s.cash) cash"
                            f" FROM sales s JOIN users u ON u.id=s.user_id WHERE date(s.ts) BETWEEN ? AND ?"
                            f" GROUP BY u.id, s.counter", r),
        "purchases": one(c, f"SELECT COALESCE(SUM(total),0) total FROM purchases WHERE cancelled=0 AND {w}", r)["total"],
        "stock_value": one(c, "SELECT COALESCE(SUM(MAX(stock,0)*cost/1000),0) v FROM items WHERE active=1")["v"],
        "receivable": one(c, "SELECT COALESCE(SUM(b),0) v FROM (SELECT SUM(amount) b FROM cust_ledger"
                             " GROUP BY customer_id) WHERE b>0")["v"],
        "payable": one(c, "SELECT COALESCE(SUM(b),0) v FROM (SELECT SUM(amount) b FROM sup_ledger"
                          " GROUP BY supplier_id) WHERE b>0")["v"],
    }


def settings_get(c, user, q):
    return settings(c)


def settings_save(c, user, d):
    st = settings(c)
    for k in st:
        if k in d:
            v = text(d[k], limit=300)
            if k == "gstin":
                v = gstin(v)
            if k == "scheme" and v not in ("regular", "composition", "unregistered"):
                raise Err("Invalid GST type")
            if k == "upi_id" and v and not re.fullmatch(r"[A-Za-z0-9._-]+@[A-Za-z0-9._-]+", v):
                raise Err("A UPI ID looks like name@bank")
            if k in ("loyalty_per100", "point_value"):
                v = f"{num(v, k, 0, 1000):g}"
            if k == "paper" and v not in ("58", "80", "A4"):
                raise Err("Invalid paper size")
            if v != st[k]:
                audit(c, user, "setting changed", f"{k}: {st[k]} to {v}")
            c.execute("UPDATE settings SET value=? WHERE key=?", (v, k))
    return settings(c)

