# Version 2 plan: Laravel + MySQL + Next.js

Status (2026-12-16): built on the branch `v2-laravel-nextjs` in four phases, with a Windows
set-up. See `README-v2.md` for running it. The Python app on `main` stays the working version until
version 2 replaces it.

## Stack
- `backend/`: latest Laravel the installed PHP supports, REST API, token auth, owner/cashier roles
- Database: MySQL 8, money in paise (integers), quantity in thousandths
- `frontend/`: latest Next.js, React, TypeScript, Tailwind CSS, charts on the dashboard
- `windows/run.bat` installs and starts everything on the shop computer; the database is the MySQL in XAMPP

## Features to carry over
Port the behaviour of `logic.py`, `features.py` and `more.py`, and the cases in `tests/test_pos.py`:
billing with GST-inclusive prices, idempotent bill creation, consecutive invoice numbers per
financial year under concurrent counters, split payments, hold/resume, returns with credit notes,
barcode generation and label printing, offers and bulk price, loyalty points, inventory, purchases,
stock take, reorder and expiry, customers and suppliers ledgers, cash register shifts, expenses,
dashboard, reports, analytics, day book, audit log, UPI QR, customer screen, CSV import/export, backup.

## Also needed
- Script to move existing SQLite data (`data/pos.db`) into MySQL
