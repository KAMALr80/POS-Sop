"""Barcodes, offers, loyalty points, stock take, analytics, day book, customer profile."""
from datetime import date, timedelta

from logic import (Err, audit, best_price, daterange, ean13_check, milli, move, one, point_balance, rows,  # noqa: F401
                   settings)


# ---------- stock take ----------
def stocktake(c, user, d):
    counts = d.get("counts") or {}
    if not counts:
        raise Err("Scan at least one item")
    changed = 0
    for item_id, value in counts.items():
        it = one(c, "SELECT * FROM items WHERE id=? AND active=1", (int(item_id),), "Item not found")
        new = milli(value, it["name"] + " count")
        if new != it["stock"]:
            move(c, it["id"], new - it["stock"], "stock take", "", user)
            audit(c, user, "stock changed", f"{it['name']}: {it['stock'] / 1000:g} to {new / 1000:g} (stock take)")
            changed += 1
    return {"counted": len(counts), "changed": changed}


# ---------- customer profile ----------
def customer_profile(c, user, q):
    cid = int(q.get("id") or 0)
    cust = one(c, "SELECT * FROM customers WHERE id=?", (cid,), "Customer not found")
    stats = one(c, "SELECT COUNT(*) visits, COALESCE(SUM(total),0) spent, MAX(ts) last FROM sales WHERE customer_id=?", (cid,))
    stats["spent"] -= one(c, "SELECT COALESCE(SUM(t.total),0) v FROM returns t JOIN sales s ON s.id=t.sale_id"
                             " WHERE s.customer_id=?", (cid,))["v"]
    return {
        "customer": cust, "stats": stats, "points": point_balance(c, cid),
        "bills": rows(c, "SELECT id,invoice_no,ts,total,credit FROM sales WHERE customer_id=? ORDER BY id DESC LIMIT 30", (cid,)),
        "top": rows(c, "SELECT l.name, l.unit, SUM(l.qty) qty, SUM(l.amount) amount FROM sale_lines l"
                       " JOIN sales s ON s.id=l.sale_id WHERE s.customer_id=? GROUP BY l.item_id"
                       " ORDER BY amount DESC LIMIT 10", (cid,)),
    }


# ---------- analytics ----------
NET_LINES = (
    "WITH x AS (SELECT l.item_id, s.ts, l.qty, l.amount, l.taxable-l.cost profit FROM sale_lines l"
    " JOIN sales s ON s.id=l.sale_id UNION ALL SELECT l.item_id, t.ts, -r.qty, -r.amount, -(r.taxable-r.cost)"
    " FROM return_lines r JOIN returns t ON t.id=r.return_id JOIN sale_lines l ON l.id=r.sale_line_id) ")


def analytics(c, user, q):
    frm, to = daterange(q)
    r = (frm, to)
    group = ("SELECT COALESCE(NULLIF(i.{col},''),'(none)') name, SUM(x.amount) amount, SUM(x.profit) profit FROM x"
             " JOIN items i ON i.id=x.item_id WHERE date(x.ts) BETWEEN ? AND ? GROUP BY 1 ORDER BY amount DESC")
    since = (date.today() - timedelta(days=60)).isoformat()
    return {
        "categories": rows(c, NET_LINES + group.format(col="category"), r),
        "brands": rows(c, NET_LINES + group.format(col="brand"), r),
        "hours": rows(c, "SELECT CAST(strftime('%H',ts) AS INTEGER) hour, COUNT(*) bills, SUM(total) amount"
                         " FROM sales WHERE date(ts) BETWEEN ? AND ? GROUP BY hour ORDER BY hour", r),
        "months": rows(c, NET_LINES + "SELECT strftime('%Y-%m',ts) month, SUM(amount) amount, SUM(profit) profit"
                                      " FROM x GROUP BY month ORDER BY month DESC LIMIT 12"),
        "customers": rows(c, "SELECT c.name, c.phone, COUNT(*) bills, SUM(s.total) amount FROM sales s"
                             " JOIN customers c ON c.id=s.customer_id WHERE date(s.ts) BETWEEN ? AND ?"
                             " GROUP BY c.id ORDER BY amount DESC LIMIT 20", r),
        "dead": rows(c, "SELECT name, unit, stock, stock*cost/1000 value FROM items WHERE active=1 AND stock>0"
                        " AND id NOT IN (SELECT l.item_id FROM sale_lines l JOIN sales s ON s.id=l.sale_id"
                        " WHERE date(s.ts)>=?) ORDER BY value DESC LIMIT 100", (since,)),
    }


def daybook(c, user, q):
    """Every payment in (+) and out (-), with its mode and reference."""
    frm, to = daterange(q)
    out = []

    def add(sql, kind, mode, sign):
        for x in c.execute(sql, (frm, to)):
            if x["amount"]:
                out.append({"ts": x["ts"], "kind": kind, "mode": x["mode"] if mode is None else mode,
                            "ref": x["ref"], "amount": sign * x["amount"]})

    w = " WHERE date(ts) BETWEEN ? AND ?"
    for mode in ("cash", "upi", "card"):
        ref = "invoice_no" if mode == "cash" else "invoice_no || CASE pay_ref WHEN '' THEN '' ELSE ' · ' || pay_ref END"
        add(f"SELECT ts, {ref} ref, {mode} amount FROM sales" + w, "Sale", mode, 1)
    for mode in ("cash", "upi"):
        add(f"SELECT ts, note_no ref, {mode} amount FROM returns" + w, "Refund", mode, -1)
    add("SELECT ts, note ref, mode, -amount amount FROM cust_ledger" + w + " AND kind='payment'",
        "Credit received", None, 1)
    add("SELECT ts, note ref, mode, -amount amount FROM sup_ledger" + w + " AND kind='payment'",
        "Supplier payment", None, -1)
    add("SELECT ts, category || ' ' || note ref, mode, amount FROM expenses" + w + " AND deleted=0",
        "Expense", None, -1)
    totals = {}
    for x in out:
        totals[x["mode"]] = totals.get(x["mode"], 0) + x["amount"]
    return {"entries": sorted(out, key=lambda x: x["ts"], reverse=True), "totals": totals}


def offers_info(c, user, q):
    st = settings(c)
    return {"points": point_balance(c, int(q.get("id") or 0)), "point_value": float(st["point_value"] or 0)}
