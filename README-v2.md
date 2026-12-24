# Kirana POS version 2

Offline, multi-counter point of sale for grocery and general stores: billing, barcodes, GST, inventory,
purchases, customers, cash register, reports and dashboard. Version 2 has the same features and rules as
version 1 (the Python app in this folder), rebuilt as:

| Part | Folder | Built with |
|---|---|---|
| Web app (every counter opens it in a browser) | `frontend/` | Next.js 16, React 19, TypeScript, Tailwind CSS, shadcn/ui |
| API (all business rules, permissions) | `backend/` | Laravel 13 on PHP 8.3 or newer |
| Database | | MySQL in XAMPP (MariaDB 10.3 or newer); MySQL 8 also works |

What changes for the shop:
- Several counters can bill at the same moment. Invoice numbers stay consecutive per financial year
  (`2627/000001`), and pressing Pay twice or losing the network never makes a second bill.
- A dashboard with charts, dark mode, a faster billing screen, and screens that work on a tablet.
- Nothing is loaded from the internet while the shop works. Fonts and scripts are part of the app.

Everything runs on the shop's server computer with XAMPP. Every other counter, tablet
or phone only needs a browser on the same network.

---

## Install with XAMPP (Windows)

### Install these first
| Program | Where | Notes |
|---|---|---|
| XAMPP | [apachefriends.org](https://www.apachefriends.org/) | Its MySQL is the database. A XAMPP with PHP 8.3 or newer also gives you PHP |
| PHP 8.3 or newer, if your XAMPP has an older one | [windows.php.net/download](https://windows.php.net/download/) (x64 Thread Safe zip) | Unzip it to `C:\php`. XAMPP keeps its own PHP for other projects |
| Composer 2 | [getcomposer.org/download](https://getcomposer.org/download/) (Composer-Setup.exe) | |
| Node.js LTS | [nodejs.org](https://nodejs.org/) | |

### Install and start
1. Put this folder somewhere permanent, for example `D:\pos`.
2. Double-click **`windows\run.bat`**. The first time it installs (5 to 10 minutes, needs internet), then it
   starts the POS and opens it in the browser. After that it only starts, and needs no internet.
3. Keep its window open while the shop works; closing it stops the POS.

What the installer does: finds PHP, Composer and Node.js, starts XAMPP's MySQL if it is off, creates the
database `sop_pos` with its own user and password (written to `backend\.env`), downloads the packages, creates
the tables and builds the web app. It asks for the MySQL root password only if you have set one. Your other
XAMPP databases, `php.ini` and projects are not changed. The log is `windows\logs\install.log`.

- To try the POS with made-up sales: `windows\run.bat -Demo` on the first start.
- Two shops on one computer: a second folder, installed with `windows\install.bat -DbName sop_pos2 -DbUser sop_pos2`.
- On the server computer the first-time setup needs no code. On another device, use the code that the
  installer printed (or run `php artisan pos:setup-code` in the `backend` folder).
- You can see the tables in phpMyAdmin (`http://localhost/phpmyadmin`). Do not edit them there: the POS keeps
  stock, ledgers and invoice numbers in step with each other.

### Other counters
Open TCP port 3000 for private networks. In PowerShell **as administrator**:
```
New-NetFirewallRule -DisplayName "Kirana POS" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -Action Allow
```
The Wi-Fi or network must be set to **Private** in Windows settings. Reserve a fixed IP for the server
computer in the router.

### Start with Windows
Press `Win+R`, type `shell:startup`, and put a shortcut to `windows\start.bat` in that folder. It
starts MySQL too if XAMPP has not.

### More than three counters
`start.bat` runs the API with PHP's built-in server, which on Windows answers one request at a time.
That is fine for one to three counters. For more, serve the API with Apache from XAMPP (with PHP 8.3 or
newer). Add to `C:\xampp\apache\conf\extra\httpd-vhosts.conf` (change the folder), restart Apache, and
install Apache as a service in the XAMPP Control Panel:
```
Listen 127.0.0.1:8000
<VirtualHost 127.0.0.1:8000>
    DocumentRoot "D:/pos/backend/public"
    <Directory "D:/pos/backend/public">
        AllowOverride All
        Require local
    </Directory>
</VirtualHost>
```
`start.bat` notices the API already answering on port 8000 and then starts only the web app and the
backup scheduler.

### Ports
| Port | Used by |
|---|---|
| 3000 | the POS web app (counters open this) |
| 8000 | the API, on this computer only |

If another program already uses port 8000, `start.bat` picks a free port from 8010 for the API by itself; if port 3000 is
taken, the POS opens on 3100. Change the web port with `windows\start.bat -WebPort 3001`.

## First-day setup
1. **Settings:** shop details, GSTIN, GST type, printer paper, UPI ID, loyalty points.
2. **Settings > Staff:** one login per cashier. Cashiers can bill, take payments and run the cash
   register. Returns, reports, purchases, prices, stock corrections and settings are for the owner only; the API
   refuses them for cashiers even if someone calls it directly.
3. **Inventory:** add items, or import a CSV (export first to get the format).
4. Confirm each item's **GST % and HSN** with your accountant. The software does not choose rates.

## Subscriptions and the admin console
The POS provider (you, if you sell this POS) has a separate console at `http://<server>:3000/admin`.

**First time:** open `/admin` on the server computer and create the admin account. From another device,
run `php artisan pos:admin you@example.com` in the `backend` folder; the same command sets a new password
if it is forgotten. Do this before handing the computer to the shop: until then anyone sitting at it could.

1. **UPI and alerts:** enter your UPI ID (the shop then gets a QR with the exact amount), or upload a QR picture.
   Add a phone and WhatsApp number for the shop's Call and WhatsApp buttons.
2. The owner opens **Subscription**, chooses a plan, scans the QR, pays, and enters the 12-digit UTR.
3. The console rings and shows the payment. **Find it in your bank or UPI app first**: software cannot check a UPI
   payment. Then approve or reject. An approved plan switches on by itself on every counter.

| Rule | How it works |
|---|---|
| Plans | Starter ₹999 for 90 days, Business ₹4,999 and Enterprise ₹15,000 for a year. Prices, days, features and limits are edited under **Plans** |
| Locks | Checked by the API, not only hidden: features, users, items, and counters per day |
| Trial | 14 days with every feature |
| After the end | 7 grace days, then view-only: no billing, but data, backup, closing the cash register and renewing still work |
| Upgrade | Unused days of the current plan come off the price. A lower plan can start after the current one ends |
| Logins | Owner email and password are changed only in the console. The owner still manages cashiers |
| Backups | The backup an owner downloads has no provider data, and restoring one does not change the subscription |

**Phone alerts:** install the free [ntfy](https://ntfy.sh) app, subscribe to a long secret name and enter
`https://ntfy.sh/<that name>` in the console. Anyone who knows the name can read the alerts.

**Limits:** one installation is one shop, so each shop has its own console. The program runs on the shop's own
computer; someone with full control of that computer could change its database.

## Moving from version 1
Everything comes across: items, stock history, bills with their invoice numbers, returns, customers and
their credit, suppliers, purchases, cash register, expenses, loyalty points and the audit log. Staff keep
their names and PINs. Import **before** creating the owner account in version 2.

1. Stop version 1 (close its window) so its last bills are saved.
2. In the `backend` folder run:
   ```
   php artisan pos:import-sqlite ..\data\pos.db
   ```
3. Log in with the version 1 owner name and PIN.

The import reads the old file without changing it, and writes nothing unless every table imports. If the
version 2 database already has data, add `--fresh` to replace it (it asks first).

## Backups
- Automatic at 13:00 and 22:30, newest 60 kept, in `backend\storage\app\backups`, or set `POS_BACKUP_DIR` in `backend\.env` to another drive.
- The owner can download one any time under **Settings > Download backup**. Copy one to a pen drive every week.
- Backups are plain SQL files.

**Restore** replaces all data with the backup. It saves the current data as a backup first. Stop billing
on every counter, then in the `backend` folder run
`php artisan pos:restore storage\app\backups\<file>.sql`.

## Updating to a newer version
Close the POS window, replace the files (keep `backend\.env`), run `windows\install.bat`, then start again.
The tables are upgraded automatically.

## Keys (billing)
F2 scan or search · F9 payment · F4 hold · Enter add item · Esc close the receipt and start the next bill

## Troubleshooting
| Problem | What to do |
|---|---|
| "The POS server is not answering" | Is the POS window open, and MySQL running (green in the XAMPP Control Panel)? |
| The POS opens on port 3100, not 3000 | Another program, or an older POS, uses port 3000; the window names it. Close it and start again. |
| Other counters cannot open the POS | Firewall rule for port 3000, network set to Private, same Wi-Fi as the server. |
| "Too many wrong attempts" | Wait one minute. |
| Errors | `windows\logs` (install and start) and `backend\storage\logs` (the API). |

## Limits
- Plain HTTP on the shop network: use only your own password-protected Wi-Fi and never expose it to the internet.
- UPI and card payments are **not** verified automatically; check your payment app or card machine.
- CGST + SGST only. No IGST, e-invoice, e-way bill or GST portal filing.
- No direct weighing scale or cash drawer connection. Single shop, not a chain.
- If the server computer is off, all counters stop. A UPS is recommended.

---

## For developers

| Folder | What is there |
|---|---|
| `backend/` | Laravel API. Rules in `app/Services`, arithmetic in `app/Support/Pos.php`, routes in `routes/api.php`. See `backend/README.md`. |
| `frontend/` | Next.js app. Screens in `src/app`, API proxy in `src/app/api/[...path]`. See `frontend/README.md`. |
| `windows/` | `run.bat` (install if needed, then start), `install.ps1`, `start.ps1`, `common.ps1` |
| `logic.py`, `features.py`, `more.py`, `tests/` | Version 1, the specification for version 2 |

Rules that hold everywhere: money is integer paise and quantity integer thousandths (never floats);
prices include GST and are split into CGST and SGST exactly as `logic.py` does; every write is one
database transaction with row locks; permissions are checked by the API. SQL must run on MySQL 8 and on
MariaDB: MariaDB's ONLY_FULL_GROUP_BY does not match a GROUP BY expression with the same expression in
SELECT, so group by a plain column (work the value out in a derived table first).

Development, with the MySQL in XAMPP. As root, create the databases
`pos` and `pos_test` (the tests use it) and a user `pos` with all rights on both:
```
CREATE DATABASE pos CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE pos_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'pos'@'localhost' IDENTIFIED BY 'pos';
CREATE USER 'pos'@'127.0.0.1' IDENTIFIED BY 'pos';
GRANT ALL ON pos.* TO 'pos'@'localhost'; GRANT ALL ON pos_test.* TO 'pos'@'localhost';
GRANT ALL ON pos.* TO 'pos'@'127.0.0.1'; GRANT ALL ON pos_test.* TO 'pos'@'127.0.0.1';

cd backend
composer install
copy .env.example .env      # DB_PASSWORD=pos, APP_ENV=local, APP_DEBUG=true
php artisan key:generate
php artisan migrate
php artisan serve --port=8001

cd frontend
npm install
set API_URL=http://127.0.0.1:8001 && npm run dev     # PowerShell: $env:API_URL="http://127.0.0.1:8001"; npm run dev
```

`php artisan pos:demo-data` fills an **empty** database with a demo shop and 45 days of sales, for trying
the dashboard and reports. It refuses a database that already has users. Never run it for a real shop.

Checks:
```
cd backend  && php artisan test && vendor/bin/pint --test
cd frontend && npm run lint && npx tsc --noEmit && npm run build
```
