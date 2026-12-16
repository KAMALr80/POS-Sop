"""Cash register shifts, expenses, dashboard, reorder, expiry, audit."""
from datetime import date, timedelta

from db import now
from logic import Err, audit, daterange, half_up, one, paise, rows, text

EXPENSE_CATEGORIES = ("rent", "electricity", "salary", "transport", "refreshments", "repair", "other")


# ---------- cash register / shift ----------
def shift_cash(c, shift):
    """Cash in and out of this user's drawer during the shift."""
    a = (shift["user_id"], shift["opened"], shift["closed"] or "9999")

    def total(table, col, extra=""):
        return c.execute(f"SELECT COALESCE(SUM({col}),0) v FROM {table} WHERE user_id=? AND ts>=? AND ts<=? {extra}",
                         a).fetchone()["v"]

    parts = {
        "opening": shift["opening"],
        "sales": total("sales", "cash"),
        "udhaar": -total("cust_ledger", "amount", "AND kind='payment' AND mode='cash'"),
        "returns": -total("returns", "cash"),
        "supplier": total("sup_ledger", "amount", "AND kind='payment' AND mode='cash'"),
        "expenses": -total("expenses", "amount", "AND mode='cash' AND deleted=0"),
    }
    parts["expected"] = sum(parts.values())
    return parts


def open_shift(c, user):
    r = c.execute("SELECT * FROM shifts WHERE user_id=? AND closed IS NULL", (user["id"],)).fetchone()
    return dict(r) if r else None


def shift_get(c, user, q):
    cur = open_shift(c, user)
    if cur:
        cur["cash"] = shift_cash(c, cur)
    sql = "SELECT s.*, u.name user FROM shifts s JOIN users u ON u.id=s.user_id WHERE s.closed IS NOT NULL "
    if user["role"] == "owner":
        history = rows(c, sql + "ORDER BY s.id DESC LIMIT 60")
    else:
        history = rows(c, sql + "AND s.user_id=? ORDER BY s.id DESC LIMIT 10", (user["id"],))
    return {"current": cur, "history": history}


def shift_open(c, user, d):
    if open_shift(c, user):
        raise Err("Your register is already open")
    c.execute("INSERT INTO shifts(user_id,opened,opening) VALUES(?,?,?)",
              (user["id"], now(), paise(d.get("opening"), "Opening cash")))
    return {"ok": True}


def shift_close(c, user, d):
    cur = open_shift(c, user)
    if not cur:
        raise Err("No register is open")
    if d.get("counted") in (None, ""):
        raise Err("Count the drawer and enter the cash")
    counted = paise(d.get("counted"), "Cash")
    cur["closed"] = now()
    expected = shift_cash(c, cur)["expected"]
    c.execute("UPDATE shifts SET closed=?, expected=?, counted=?, note=? WHERE id=?",
              (cur["closed"], expected, counted, text(d.get("note")), cur["id"]))
    if counted != expected:
        audit(c, user, "register difference", f"Expected ₹{expected / 100:.2f}, counted ₹{counted / 100:.2f}")
    return {"expected": expected, "counted": counted, "difference": counted - expected}


# ---------- expenses ----------
def expense_add(c, user, d):
    cat = d.get("category") if d.get("category") in EXPENSE_CATEGORIES else "other"
    mode = d.get("mode") if d.get("mode") in ("cash", "upi", "bank") else "cash"
    c.execute("INSERT INTO expenses(ts,category,amount,mode,note,user_id) VALUES(?,?,?,?,?,?)",
              (now(), cat, paise(d.get("amount"), "Amount", 0.01), mode, text(d.get("note")), user["id"]))
    return {"ok": True}


def expense_delete(c, user, d):
    e = one(c, "SELECT * FROM expenses WHERE id=? AND deleted=0", (int(d.get("id") or 0),))
    c.execute("UPDATE expenses SET deleted=1 WHERE id=?", (e["id"],))
    audit(c, user, "expense deleted", f"{e['category']} ₹{e['amount'] / 100:.2f} {e['note']}")
    return {"ok": True}


def expenses_list(c, user, q):
    frm, to = daterange(q)
    sql = ("SELECT e.*, u.name user FROM expenses e JOIN users u ON u.id=e.user_id"
           " WHERE deleted=0 AND date(e.ts) BETWEEN ? AND ? ")
    if user["role"] == "owner":
        return rows(c, sql + "ORDER BY e.id DESC", (frm, to))
    return rows(c, sql + "AND e.user_id=? ORDER BY e.id DESC", (frm, to, user["id"]))


# ---------- reorder / expiry / dashboard ----------
def sold_since(c, since):
    """item_id -> net quantity sold (milli)."""
    out = {r["item_id"]: r["q"] for r in c.execute(
        "SELECT l.item_id, SUM(l.qty) q FROM sale_lines l JOIN sales s ON s.id=l.sale_id"
        " WHERE date(s.ts)>=? GROUP BY l.item_id", (since,))}
    for r in c.execute("SELECT l.item_id, SUM(rl.qty) q FROM return_lines rl JOIN returns t ON t.id=rl.return_id"
                       " JOIN sale_lines l ON l.id=rl.sale_line_id WHERE date(t.ts)>=? GROUP BY l.item_id", (since,)):
        out[r["item_id"]] = out.get(r["item_id"], 0) - r["q"]
    return out


def reorder(c, user, q):
    """From the last 30 days of sales: what runs out when, and how much to order (15 days)."""
    today = date.today()
    sold = sold_since(c, (today - timedelta(days=29)).isoformat())
    first = c.execute("SELECT MIN(date(ts)) d FROM sales").fetchone()["d"]
    days = min(30, max(7, (today - date.fromisoformat(first)).days + 1)) if first else 30
    out = []
    for it in c.execute("SELECT * FROM items WHERE active=1 ORDER BY name"):
        per_day = max(sold.get(it["id"], 0), 0) / days
        days_left = max(it["stock"], 0) / per_day if per_day else None
        low = it["min_stock"] > 0 and it["stock"] <= it["min_stock"]
        if not (low or it["stock"] < 0 or (days_left is not None and days_left < 7)):
            continue
        want = max(per_day * 15, it["min_stock"] * 2) - it["stock"]
        step = 100 if it["unit"] in ("kg", "ltr", "mtr") else 1000
        order = max(0, -(-int(round(want)) // step) * step)
        out.append({"name": it["name"], "unit": it["unit"], "stock": it["stock"], "per_day": round(per_day),
                    "days_left": None if days_left is None else int(days_left), "order": order,
                    "cost": half_up(order * it["cost"], 1000)})
    return sorted(out, key=lambda x: (x["days_left"] is None, x["days_left"] or 0))


def expiring(c, user, q):
    limit = (date.today() + timedelta(days=30)).isoformat()
    return rows(c, "SELECT l.id, i.name, i.unit, i.stock, l.qty, l.expiry, s.name supplier FROM purchase_lines l"
                   " JOIN items i ON i.id=l.item_id JOIN purchases p ON p.id=l.purchase_id"
                   " JOIN suppliers s ON s.id=p.supplier_id WHERE l.expiry<>'' AND l.expiry<=? AND l.cleared=0"
                   " AND p.cancelled=0 AND i.stock>0 AND i.active=1 ORDER BY l.expiry", (limit,))


def expiry_clear(c, user, d):
    c.execute("UPDATE purchase_lines SET cleared=1 WHERE id=?", (int(d.get("id") or 0),))
    return {"ok": True}


def dashboard(c, user, q):
    today = date.today()
    start = today - timedelta(days=13)
    by_day = {(start + timedelta(days=n)).isoformat(): 0 for n in range(14)}
    for table, sign in (("sales", 1), ("returns", -1)):
        for r in c.execute(f"SELECT date(ts) d, SUM(total) t FROM {table} WHERE date(ts)>=? GROUP BY d",
                           (start.isoformat(),)):
            if r["d"] in by_day:
                by_day[r["d"]] += sign * r["t"]
    t = one(c, "SELECT COUNT(*) bills, COALESCE(SUM(cash),0) cash, COALESCE(SUM(upi),0) upi,"
               " COALESCE(SUM(card),0) card, COALESCE(SUM(credit),0) credit FROM sales WHERE date(ts)=?",
            (today.isoformat(),))
    return {
        "today": by_day[today.isoformat()], "yesterday": by_day[(today - timedelta(days=1)).isoformat()],
        "days": [{"date": d, "total": v} for d, v in by_day.items()], "payments": t,
        "reorder": len(reorder(c, user, q)), "expiring": len(expiring(c, user, q)),
        "receivable": one(c, "SELECT COALESCE(SUM(b),0) v FROM (SELECT SUM(amount) b FROM cust_ledger"
                             " GROUP BY customer_id) WHERE b>0")["v"],
        "open_shifts": rows(c, "SELECT u.name, s.opened FROM shifts s JOIN users u ON u.id=s.user_id"
                               " WHERE s.closed IS NULL"),
    }


def audit_list(c, user, q):
    return rows(c, "SELECT a.ts, a.action, a.detail, u.name user FROM audit a JOIN users u ON u.id=a.user_id"
                   " ORDER BY a.id DESC LIMIT 300")
