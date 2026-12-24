# Kirana POS

Offline, multi-counter point of sale for grocery and general stores: billing, barcodes, GST, inventory, payments, customers and reports. Needs only Python. No `pip install`, no monthly fee, no internet.

## Features
| Area | What you get |
|---|---|
| Billing | Barcode scan, loose goods, discount, split payment (Cash / UPI / Card / Credit), hold and resume, returns with credit note |
| Barcodes | A barcode is generated for every item that has none; sticker printing on 50x25 mm, 38x25 mm or A4 |
| Offers | Dated offer price, bulk (wholesale) price, loyalty points |
| Payments | UPI QR with the bill amount, transaction reference, day book of all money in and out |
| Inventory | Stock, purchases, stock take by scanning, reorder suggestions, expiry alerts |
| Customers | Credit ledger, points, purchase history, WhatsApp reminder |
| Suppliers | Purchase entry, supplier ledger and payments |
| Reports | Dashboard, sales, profit, GST and HSN, category, brand, busiest hours, monthly trend, slow stock |
| Control | Owner and cashier logins, cash register shifts, expenses, audit log, daily backup |
| Customer screen | Second display showing the bill and UPI QR |

## Install (server computer only)
1. Install Python 3.9 or newer from https://www.python.org/downloads/. On Windows tick **Add python.exe to PATH**.
2. Download this repository (Code > Download ZIP, or `git clone`) to a permanent folder such as `D:\pos`.
3. Windows: double-click `start-windows.bat`. Linux / Mac: `./start.sh`.
4. Keep that window open. Open `http://localhost:8000` and create the owner account.

To start with the computer: press `Win+R`, type `shell:startup`, and put a shortcut to `start-windows.bat` there.

**Updating from an older copy:** stop the server, keep your `data` folder, replace the other files and start again. The database upgrades itself.

## Add more counters
- Connect every device to the same router.
- Open the "Other counters" address shown in the server window.
- Allow Python through Windows Firewall for **private networks** only.
- Reserve a fixed IP for the server computer in your router.
- Give each counter its own name under Settings.

## First-day setup
1. **Settings:** shop details, GSTIN, GST type, printer paper, UPI ID, loyalty points.
2. **Settings > Staff:** one login per cashier.
3. **Inventory:** add items one by one, or import a CSV (export first to get the format). Keep the barcode column as **Text** in Excel.
4. Confirm each item's **GST % and HSN** with your accountant. The software does not choose rates.
5. **Customers:** add existing credit balances as opening credit.

## Barcodes and labels
- Leave the barcode blank when adding an item and one is created (in-store EAN-13 starting with 2). Packs that already have a barcode: scan it into the field instead.
- After saving an item or a purchase you are offered labels. The **Labels** screen prints any item at any time.
- Print at 100% scale with margins set to None. Scan one test sticker before printing a batch.

## Scanner, printer, customer screen
- Any USB scanner that types like a keyboard and sends Enter.
- Install the printer driver. In the print dialog set margins to None and turn off headers and footers. For printing without a dialog, add `--kiosk-printing` to the Chrome shortcut target.
- **Customer screen:** open it from the menu on the billing computer and drag the window to the second monitor. It does not work on a separate device.

## Keys
F2 scan box · F9 payment · F4 hold · Enter add item · Esc close

## Backup and restore
Data is in `data/pos.db`, with daily copies in `data/backups/`. Once a week use Settings > Download backup and keep the file on a pen drive. To restore: stop the server, move `pos.db`, `pos.db-wal` and `pos.db-shm` out of `data`, copy the backup there as `pos.db`, start again.

## Limits
- The connection is plain HTTP: use only your own password-protected WiFi and never expose it to the internet.
- UPI and card payments are **not** verified automatically; check your payment app or card machine. No payment gateway is connected.
- CGST + SGST only. No IGST, e-invoice, e-way bill or GST portal filing.
- No direct weighing scale or cash drawer connection. Single shop, not a chain.
- If the server computer is off, all counters stop. A UPS is recommended.

## Code
| File | Purpose |
|---|---|
| `server.py` | Web server, login, permissions |
| `logic.py` | Billing, stock, purchase, ledgers, reports |
| `features.py` | Cash register, expenses, dashboard, reorder, expiry, audit |
| `more.py` | Stock take, analytics, day book, customer profile |
| `db.py` | SQLite schema, upgrades, backup |
| `static/` | Screens (plain JavaScript) |

## Tests
`python -m unittest discover -s tests` (never touches real data).

Third-party code in `static/vendor/`, both MIT: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, [JsBarcode](https://github.com/lindell/JsBarcode) by Johan Lindell.

## Subscriptions and admin console

Version 2 (Laravel, MySQL, Next.js) has the newer and fuller form of this: see `README-v2.md`. In version 1:

* **Owner screen:** *Subscription* tab with plan cards, coupon code, a UPI QR with the exact amount, UTR entry, payment history and printable invoices. A banner shows trial / renewal / expiry status.
* **Admin console:** open `http://<server>:8000/admin`. Create the admin account once, on the server computer, or start the server with `POS_ADMIN_EMAIL` and `POS_ADMIN_PASSWORD` set. The admin approves or rejects payments, edits plans and features, creates coupons, sets the UPI ID or uploads a QR image, grants / extends / suspends a plan, and changes the email and password of the shop owner and cashiers. Only the admin can change the owner's password.
* **Feature gating** is enforced on the server (HTTP 402 with a clear message), including limits on users, items and counters. After expiry there is a grace period (default 7 days); after that billing stops but viewing, backup and the Subscription page keep working.
* **Alerts:** the admin page beeps and shows a browser notification when a payment arrives. For a real phone push, put an [ntfy.sh](https://ntfy.sh) topic URL under *Payment setup*.
* New installs start on a 14-day trial with every feature on. Prices, periods and features of the Starter / Business / Enterprise plans are all editable.
* UPI payments cannot be verified by software. Always match the amount and UTR in your bank app before pressing Approve.
* The app is installable on phones and tablets (PWA) and has a mobile bottom-tab layout and a tablet layout.
* One install serves one shop. A hosted multi-shop service needs a cloud deployment.
