# Kirana POS v2: backend (Laravel 13 API)

The Python app in the repository root (logic.py, features.py, more.py, server.py) is the specification.
Every business rule here is a port of it; tests/fixtures/golden.json holds vectors produced by the Python code.

- Money is integer paise, quantity integer thousandths, GST rate DECIMAL(5,2) percent (basis points in code).
  Pure arithmetic lives in app/Support/Pos.php; never use floats for money.
- Services (app/Services) hold the rules; controllers are thin. Every write request is one DB transaction
  (Controller::tx), retried on deadlock. Lock order everywhere: items (by id) -> customer -> doc_counters.
- Bill creation (SaleService::create) is idempotent on request_id and gets consecutive invoice numbers per
  financial year from doc_counters under a row lock. MySQL runs at READ COMMITTED (config/database.php).
- Permissions are route middleware: `pos` (logged-in, active) and `owner`. PermissionTest checks every route.
- Subscriptions: SubscriptionService (shop side, state and limits) and PlatformService (provider console). A new feature
  needs a key in Support/Features, `plan:<key>` on its routes, and a probe in SubscriptionTest. Provider tables are left out
  of the shop's backups (BackupService::PLATFORM), so do not add foreign keys from them to shop tables.
- Tests need MySQL 8 or MariaDB 10.11+ (database pos_test, credentials from .env): `php artisan test`.
  SQL must work on both: MariaDB rejects a GROUP BY expression repeated in SELECT, so group by a plain column.
- `php artisan pos:demo-data` fills an EMPTY database with a demo shop and weeks of sales (it refuses a
  database that has users). For trying the dashboard; never on a real shop.
- Docker: `Dockerfile` (PHP 8.6 + Apache) and `docker/`. The entrypoint keeps APP_KEY in the storage volume,
  runs migrations and prints the setup code; the scheduler is the same image started with `scheduler`.
  `pos:import-sqlite` reads a temp copy of pos.db + pos.db-wal, so a read-only folder works.
