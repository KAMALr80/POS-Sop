"""Database: SQLite. Money is stored in paise, quantity in thousandths (milli)."""
import os
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime

BASE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("POS_DATA", os.path.join(BASE, "data"))
DB_PATH = os.path.join(DATA_DIR, "pos.db")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK(role IN ('owner','cashier')), salt TEXT NOT NULL, pin_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY, name TEXT NOT NULL, barcode TEXT UNIQUE,
  unit TEXT NOT NULL DEFAULT 'pcs', hsn TEXT NOT NULL DEFAULT '', gst_rate REAL NOT NULL DEFAULT 0,
  mrp INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL, cost INTEGER NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0, min_stock INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', credit_limit INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cust_ledger(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
  ts TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, mode TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS sup_ledger(id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  ts TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, mode TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY, invoice_no TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL UNIQUE, req_hash TEXT NOT NULL,
  ts TEXT NOT NULL, user_id INTEGER NOT NULL, counter TEXT NOT NULL, scheme TEXT NOT NULL,
  customer_id INTEGER, cust_name TEXT NOT NULL DEFAULT '', cust_gstin TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, roundoff INTEGER NOT NULL, total INTEGER NOT NULL,
  taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL,
  cash INTEGER NOT NULL, upi INTEGER NOT NULL, card INTEGER NOT NULL, credit INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sale_lines(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id),
  item_id INTEGER NOT NULL REFERENCES items(id), name TEXT NOT NULL, hsn TEXT NOT NULL, unit TEXT NOT NULL,
  qty INTEGER NOT NULL, price INTEGER NOT NULL, mrp INTEGER NOT NULL, amount INTEGER NOT NULL,
  gst_rate REAL NOT NULL, taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL,
  cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS returns(id INTEGER PRIMARY KEY, note_no TEXT NOT NULL UNIQUE, sale_id INTEGER NOT NULL REFERENCES sales(id),
  ts TEXT NOT NULL, user_id INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL,
  taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL,
  cash INTEGER NOT NULL, upi INTEGER NOT NULL, credit INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS return_lines(id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES returns(id),
  sale_line_id INTEGER NOT NULL REFERENCES sale_lines(id), qty INTEGER NOT NULL, amount INTEGER NOT NULL,
  taxable INTEGER NOT NULL, cgst INTEGER NOT NULL, sgst INTEGER NOT NULL, cost INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  bill_no TEXT NOT NULL DEFAULT '', ts TEXT NOT NULL, user_id INTEGER NOT NULL, total INTEGER NOT NULL,
  paid INTEGER NOT NULL, mode TEXT NOT NULL DEFAULT '', cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS purchase_lines(id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  item_id INTEGER NOT NULL REFERENCES items(id), qty INTEGER NOT NULL, cost INTEGER NOT NULL, amount INTEGER NOT NULL,
  gst_rate REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stock_moves(id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id),
  ts TEXT NOT NULL, qty INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS held(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, label TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  opened TEXT NOT NULL, opening INTEGER NOT NULL, closed TEXT, expected INTEGER, counted INTEGER, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL,
  mode TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, user_id INTEGER NOT NULL,
  action TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS points(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id),
  ts TEXT NOT NULL, points INTEGER NOT NULL, ref TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_points ON points(customer_id);
CREATE TABLE IF NOT EXISTS platform(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admins(id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  salt TEXT NOT NULL, pw_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_sessions(token_hash TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id),
  expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS plans(code TEXT PRIMARY KEY, name TEXT NOT NULL, tagline TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL, period_days INTEGER NOT NULL, features TEXT NOT NULL, max_users INTEGER NOT NULL DEFAULT 0,
  max_items INTEGER NOT NULL DEFAULT 0, max_counters INTEGER NOT NULL DEFAULT 0, popular INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS subscription(id INTEGER PRIMARY KEY CHECK(id=1), plan_code TEXT NOT NULL, status TEXT NOT NULL,
  started TEXT NOT NULL, expires TEXT NOT NULL, paid_amount INTEGER NOT NULL DEFAULT 0, period_days INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS coupons(code TEXT PRIMARY KEY COLLATE NOCASE, percent REAL NOT NULL DEFAULT 0,
  flat INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
  valid_to TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sub_orders(id INTEGER PRIMARY KEY, order_no TEXT NOT NULL UNIQUE, plan_code TEXT NOT NULL,
  plan_name TEXT NOT NULL, ts TEXT NOT NULL, base_price INTEGER NOT NULL, credit INTEGER NOT NULL, discount INTEGER NOT NULL,
  coupon TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL, period_days INTEGER NOT NULL, status TEXT NOT NULL,
  utr TEXT UNIQUE, payer_note TEXT NOT NULL DEFAULT '', submitted TEXT, decided TEXT, decided_by TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '', invoice_no TEXT UNIQUE, user_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  body TEXT NOT NULL, ref INTEGER, is_read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS admin_log(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, admin TEXT NOT NULL, action TEXT NOT NULL,
  detail TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_sales_ts ON sales(ts);
CREATE INDEX IF NOT EXISTS ix_lines_sale ON sale_lines(sale_id);
CREATE INDEX IF NOT EXISTS ix_cl ON cust_ledger(customer_id);
CREATE INDEX IF NOT EXISTS ix_sl ON sup_ledger(supplier_id);
CREATE INDEX IF NOT EXISTS ix_moves ON stock_moves(item_id);
"""

DEFAULT_SETTINGS = {
    "shop_name": "My Kirana Store", "address": "", "phone": "", "gstin": "", "state": "",
    "scheme": "regular",  # regular | composition | unregistered
    "upi_id": "", "paper": "80", "loyalty_per100": "0", "point_value": "1", "footer": "Thank you! Visit again.", "block_negative_stock": "0",
}


def now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def connect():
    c = sqlite3.connect(DB_PATH, timeout=20, isolation_level=None)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    return c


def init():
    os.makedirs(BACKUP_DIR, exist_ok=True)
    c = connect()
    c.execute("PRAGMA journal_mode=WAL")
    c.executescript(SCHEMA)
    have = {r["name"] for r in c.execute("PRAGMA table_info(purchase_lines)")}
    if "expiry" not in have:  # upgrade an older database
        c.execute("ALTER TABLE purchase_lines ADD COLUMN expiry TEXT NOT NULL DEFAULT ''")
        c.execute("ALTER TABLE purchase_lines ADD COLUMN cleared INTEGER NOT NULL DEFAULT 0")
    new_columns = {
        "items": ["category TEXT NOT NULL DEFAULT ''", "brand TEXT NOT NULL DEFAULT ''",
                  "offer_price INTEGER NOT NULL DEFAULT 0", "offer_from TEXT NOT NULL DEFAULT ''",
                  "offer_to TEXT NOT NULL DEFAULT ''", "bulk_qty INTEGER NOT NULL DEFAULT 0",
                  "bulk_price INTEGER NOT NULL DEFAULT 0"],
        "sales": ["points_earned INTEGER NOT NULL DEFAULT 0", "points_redeemed INTEGER NOT NULL DEFAULT 0",
                  "pay_ref TEXT NOT NULL DEFAULT ''"],
    }
    new_columns["users"] = ["email TEXT NOT NULL DEFAULT ''"]
    for table, columns in new_columns.items():
        have = {r["name"] for r in c.execute(f"PRAGMA table_info({table})")}
        for column in columns:
            if column.split()[0] not in have:
                c.execute(f"ALTER TABLE {table} ADD COLUMN {column}")
    for k, v in DEFAULT_SETTINGS.items():
        c.execute("INSERT OR IGNORE INTO settings VALUES(?,?)", (k, v))
    from subs import seed
    seed(c)
    from logic import new_barcode  # every item gets a barcode, including older ones
    for r in c.execute("SELECT id FROM items WHERE active=1 AND barcode IS NULL").fetchall():
        c.execute("UPDATE items SET barcode=? WHERE id=?", (new_barcode(c, r["id"]), r["id"]))
    c.close()


@contextmanager
def tx(write=False):
    """One request = one transaction. Writers queue up."""
    c = connect()
    try:
        c.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield c
        c.execute("COMMIT")
    except BaseException:
        if c.in_transaction:
            c.execute("ROLLBACK")
        raise
    finally:
        c.close()


def backup(tag="auto"):
    name = f"pos-{time.strftime('%Y%m%d-%H%M%S')}-{tag}.db"
    path = os.path.join(BACKUP_DIR, name)
    src = connect()
    dst = sqlite3.connect(path)
    with dst:
        src.backup(dst)
    dst.close()
    src.close()
    olds = sorted(f for f in os.listdir(BACKUP_DIR) if f.endswith(".db"))
    for f in olds[:-60]:
        os.remove(os.path.join(BACKUP_DIR, f))
    return path
