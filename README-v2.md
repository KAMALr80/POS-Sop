# Kirana POS version 2

Offline, multi-counter point of sale for grocery and general stores: billing, barcodes, GST, inventory,
purchases, customers, cash register, reports and dashboard. Version 2 has the same features and rules as
version 1 (the Python app in this folder), rebuilt as:

| Part | Folder | Built with |
|---|---|---|
| Web app (every counter opens it in a browser) | `frontend/` | Next.js 16, React 19, TypeScript, Tailwind CSS, shadcn/ui |
| API (all business rules, permissions) | `backend/` | Laravel 13 on PHP 8.3 or newer |
| Database | | MySQL 8.4 LTS, or MariaDB 10.11+ (the "MySQL" in XAMPP) |

What changes for the shop:
- Several counters can bill at the same moment. Invoice numbers stay consecutive per financial year
  (`2627/000001`), and pressing Pay twice or losing the network never makes a second bill.
- A dashboard with charts, dark mode, a faster billing screen, and screens that work on a tablet.
- Nothing is loaded from the internet while the shop works. Fonts and scripts are part of the app.

Run **one** of the two set-ups below on the shop's server computer. Every other counter, tablet or
phone only needs a browser on the same network. Set-up A needs no Docker.

---

## A. Windows without Docker (recommended)

### Install these first
| Program | Where | Notes |
|---|---|---|
| A database: XAMPP's MySQL (MariaDB 10.11 or newer), or MySQL 8.4 LTS Community Server | [apachefriends.org](https://www.apachefriends.org/), or [dev.mysql.com/downloads/mysql](https://dev.mysql.com/downloads/mysql/) (MSI installer, version 8.4) | It must start with Windows: in the XAMPP Control Panel (run as administrator) tick **Service** next to MySQL; MySQL 8.4 installs as a service. Note the root password (XAMPP: empty). |
| PHP 8.3 or newer | [windows.php.net/download](https://windows.php.net/download/) (x64 Thread Safe zip), or XAMPP with PHP 8.3+ | Add the PHP folder to PATH. In `php.ini` enable `pdo_mysql`, `mbstring`, `openssl`, `fileinfo`, and `pdo_sqlite` (needed only to import version 1 data). |
| Composer 2 | [getcomposer.org/download](https://getcomposer.org/download/) (Composer-Setup.exe) | |
| Node.js LTS | [nodejs.org](https://nodejs.org/) | |

**XAMPP works.** The "MySQL" inside XAMPP is MariaDB. Version 2 is tested with MariaDB 10.11 and MySQL 8.4.
To see the version, open XAMPP's **Shell** and run `mysql --version`. If it is older than 10.11, install
MySQL 8.4 instead (on port 3307 if XAMPP keeps 3306, then run `windows\install.bat -DbPort 3307`).
Other XAMPP databases are not touched: version 2 uses only its own database `pos` and user `pos`.

### Install
1. Put this folder somewhere permanent, for example `D:\pos`.
2. Double-click `windows\install.bat`. It checks the programs above, creates the MySQL database and user
   (it asks for the MySQL root password once and writes a new password into `backend\.env`), downloads the
   packages, creates the tables and builds the web app. It needs internet this one time.
3. Double-click `windows\start.bat`. Keep its window open while the shop works; closing it stops the POS.
   It opens the POS in the browser and lists the address for the other counters.
4. On the server computer the first-time setup needs no code. On another device, use the code that
   `install.bat` printed (or run `php artisan pos:setup-code` in the `backend` folder).

### Other counters
Open TCP port 3000 for private networks. In PowerShell **as administrator**:
```
New-NetFirewallRule -DisplayName "Kirana POS" -Direction Inbound -Protocol TCP -LocalPort 3000 -Profile Private -Action Allow
```
The Wi-Fi or network must be set to **Private** in Windows settings. Reserve a fixed IP for the server
computer in the router.

### Start with Windows
Press `Win+R`, type `shell:startup`, and put a shortcut to `windows\start.bat` in that folder.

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

If another program already uses port 8000, `start.bat` picks a free port from 8010 for the API by itself. Change the web port with `windows\start.bat -WebPort 3001`.

## B. With Docker (optional)

Works on Windows 10/11 with Docker Desktop, and on Linux. Needs about 5 GB of free disk and 8 GB RAM.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it.
   In Docker Desktop, turn on **Settings > General > Start Docker Desktop when you sign in**.
   Docker keeps its data on C: (change it under **Settings > Resources > Advanced > Disk image location**).
   That drive needs about 5 GB free; a full drive stops Docker. Keep it on an SSD: on a hard disk the
   first start takes many minutes and MySQL is much slower.
2. Put this folder somewhere permanent, for example `D:\pos`.
3. In that folder copy `.env.example` to `.env` and open it in Notepad. Change both passwords
   (letters and digits). Do this before the first start: MySQL keeps the passwords it started with.
4. Open a terminal in the folder and start everything. The first start needs internet to download
   the images and takes a few minutes.
   ```
   docker compose up -d --build
   ```
5. Show the first-time setup code:
   ```
   docker compose logs api
   ```
6. Open `http://localhost:3000`, fill in the shop details and the owner account, and enter the setup code.

The four parts restart on their own after a power cut once Docker Desktop is running.

| Task | Command |
|---|---|
| Status | `docker compose ps` |
| Stop / start | `docker compose stop` / `docker compose start` |
| API errors | `docker compose logs api` |
| Backup now | `docker compose exec -u www-data api php artisan pos:backup` |

Data is kept in the Docker volumes `kirana-pos_mysql-data` and `kirana-pos_api-storage`, and backups in
the `backups` folder. **Never run `docker compose down -v`**: `-v` deletes the database.

Notes:
- Only port 3000 is opened. MySQL and the API are reachable only by the other containers.
- Change the port with `WEB_PORT` in `.env`. If your shop network already uses addresses `10.89.77.x`,
  change `POS_NET_PREFIX`.
- The containers run on India time (`Asia/Kolkata`).
- On Docker Desktop (Windows) the API sees every counter as the same address. The wrong-PIN limit
  (8 tries a minute) then counts all counters together, and first-time setup always needs the setup
  code. On a Linux server each counter keeps its own address.

---

## First-day setup
1. **Settings:** shop details, GSTIN, GST type, printer paper, UPI ID, loyalty points.
2. **Settings > Staff:** one login per cashier. Cashiers can bill, take payments and run the cash
   register. Returns, reports, purchases, prices, stock corrections and settings are for the owner only; the API
   refuses them for cashiers even if someone calls it directly.
3. **Inventory:** add items, or import a CSV (export first to get the format).
4. Confirm each item's **GST % and HSN** with your accountant. The software does not choose rates.

## Subscriptions and the admin console
The POS provider (you, if you sell this POS) has a separate console at `http://<server>:3000/admin`.

**First time:** open `/admin` on the server computer and create the admin account. From another device, or with
Docker, run `php artisan pos:admin you@example.com` in the `backend` folder; the same command sets a new password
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
2. **Docker:** copy `data\pos.db`, and `data\pos.db-wal` if it is there, into the `import` folder next to
   `docker-compose.yml` (copy, do not move),
   then run:
   ```
   docker compose exec -u www-data api php artisan pos:import-sqlite /import/pos.db
   ```
   **Windows without Docker:** in the `backend` folder run:
   ```
   php artisan pos:import-sqlite ..\data\pos.db
   ```
3. Log in with the version 1 owner name and PIN.

The import reads the old file without changing it, and writes nothing unless every table imports. If the
version 2 database already has data, add `--fresh` to replace it (it asks first).

## Backups
- Automatic at 13:00 and 22:30, newest 60 kept. **Docker:** the `backups` folder.
  **Windows:** `backend\storage\app\backups`, or set `POS_BACKUP_DIR` in `backend\.env` to another drive.
- The owner can download one any time under **Settings > Download backup**. Copy one to a pen drive every week.
- Backups are plain SQL files.

**Restore** replaces all data with the backup. It saves the current data as a backup first. Stop billing
on every counter, then:
- Docker: `docker compose exec -u www-data api php artisan pos:restore /backups/<file>.sql`
- Windows: in the `backend` folder, `php artisan pos:restore storage\app\backups\<file>.sql`

## Updating to a newer version
- **Docker:** replace the files (keep `.env`), then `docker compose up -d --build`. The data stays in the volumes.
- **Windows:** close `start.bat`, replace the files (keep `backend\.env`), run `windows\install.bat` again,
  then start. The tables are upgraded automatically.

## Keys (billing)
F2 scan or search · F9 payment · F4 hold · Enter add item · Esc close the receipt and start the next bill

## Troubleshooting
| Problem | What to do |
|---|---|
| "The POS server is not answering" | The API or MySQL is stopped. Windows: is the `start.bat` window open, and MySQL running (XAMPP Control Panel: MySQL green)? Docker: `docker compose ps`. |
| `start.bat` says port 8000 is in use | Version 1 is probably running. Stop it, or use `-ApiPort 8010`. |
| Other counters cannot open the POS | Firewall rule for port 3000, network set to Private, same Wi-Fi as the server. |
| "Too many wrong attempts" | Wait one minute. |
| Errors | Windows: `backend\storage\logs`. Docker: `docker compose logs api`. |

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
| `docker-compose.yml`, `*/Dockerfile` | The Docker set-up above |
| `windows/` | `install.ps1` and `start.ps1` for Windows without Docker |
| `logic.py`, `features.py`, `more.py`, `tests/` | Version 1, the specification for version 2 |

Rules that hold everywhere: money is integer paise and quantity integer thousandths (never floats);
prices include GST and are split into CGST and SGST exactly as `logic.py` does; every write is one
database transaction with row locks; permissions are checked by the API. SQL must run on MySQL 8 and on
MariaDB: MariaDB's ONLY_FULL_GROUP_BY does not match a GROUP BY expression with the same expression in
SELECT, so group by a plain column (work the value out in a derived table first).

Development, with a local MySQL 8 or MariaDB 10.11+ (XAMPP is fine). As root, create the databases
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
