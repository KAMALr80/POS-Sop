# Version 2 plan: Laravel + MySQL + Next.js

Status (2026-12-16): planned, not built. The Python app on `main` is the working version.

Blocked on: `repo.packagist.org` is not allowed by the Claude session's network settings.
It must be added to the allowed domains before Laravel can be installed. Composer downloads
may also need `api.github.com` and `codeload.github.com`.

## Stack
- `backend/`: latest Laravel the installed PHP supports, REST API, token auth, owner/cashier roles
- Database: MySQL 8, money in paise (integers), quantity in thousandths
- `frontend/`: latest Next.js, React, TypeScript, Tailwind CSS, charts on the dashboard
- `docker-compose.yml` for running the three together on the shop computer

## Features to carry over
Port the behaviour of `logic.py`, `features.py` and `more.py`, and the cases in `tests/test_pos.py`:
billing with GST-inclusive prices, idempotent bill creation, consecutive invoice numbers per
financial year under concurrent counters, split payments, hold/resume, returns with credit notes,
barcode generation and label printing, offers and bulk price, loyalty points, inventory, purchases,
stock take, reorder and expiry, customers and suppliers ledgers, cash register shifts, expenses,
dashboard, reports, analytics, day book, audit log, UPI QR, customer screen, CSV import/export, backup.

## Also needed
- Script to move existing SQLite data (`data/pos.db`) into MySQL
