# Kirana POS v2 — API (Laravel 13, MySQL 8 or MariaDB 10.3+ (XAMPP))

REST API behind the Next.js app in `../frontend`. See the root `README-v2.md` for running the whole system.

## Conventions
- JSON in and out. Errors are `{"error": "message"}` with a 4xx status.
- Money: integer **paise** (`10500` = ₹105.00). Quantity: integer **thousandths** (`1250` = 1.25 kg).
  GST rate: percent (`5`, `18`, `0.25`). Prices include GST.
- Auth: `POST /api/login {name, pin}` returns `{token, user}`; send `Authorization: Bearer <token>`.
  Tokens last 14 hours (`SANCTUM_EXPIRATION`). Disabling a user or changing their PIN logs them out.
- `402` means the plan does not include it or has ended: middleware `plan` and `plan:<feature>` (`app/Support/Features.php`).
- Owner-only routes are marked in `routes/api.php` and refuse cashiers with 403.

## Main routes
| Area | Routes |
|---|---|
| Session | `GET boot`, `POST setup`, `POST login`, `POST logout`, `GET me` |
| Items | `GET items`, `POST items`*, `PUT items/{id}`*, `DELETE items/{id}`*, `POST items/import`*, `POST items/{id}/adjust`*, `GET items/{id}/history`*, `POST stocktake`* |
| Billing | `POST sales` (idempotent on `request_id`), `GET sales?from&to&q`, `GET sales/{id}`, `GET sales/by-invoice?no=`, `POST sales/{id}/returns`* |
| Held bills | `GET held`, `POST held`, `POST held/{id}/take` |
| Customers | `GET/POST customers`, `PUT customers/{id}`, `GET customers/{id}/ledger`, `POST customers/{id}/payments`, `GET customers/{id}/profile`, `GET customers/{id}/loyalty` |
| Suppliers* | `GET/POST suppliers`, `PUT suppliers/{id}`, `GET suppliers/{id}/ledger`, `POST suppliers/{id}/payments` |
| Purchases* | `GET/POST purchases`, `POST purchases/{id}/cancel` |
| Cash | `GET shift`, `POST shift/open`, `POST shift/close`, `GET/POST expenses`, `DELETE expenses/{id}`* |
| Reports* | `GET dashboard?days=7|14|30`, `GET reports/summary`, `GET reports/analytics`, `GET reports/daybook`, `GET reorder`, `GET expiring`, `POST expiring/{id}/clear`, `GET audit` |
| Subscription | `GET subscription`, `GET subscription/overview`*, `POST subscription/quote`*, `POST subscription/checkout`*, `POST subscription/orders/{id}/paid`*, `POST subscription/orders/{id}/cancel`*, `GET subscription/orders/{id}/invoice`* |
| Provider console | `admin/*`, with its own login (`POST admin/login`); a shop token gets 401 |
| Admin | `GET settings`, `PUT settings`*, `GET/POST users`*, `PUT users/{id}`*, `GET backup`* |

\* owner only

## Commands
```
php artisan migrate --force            # create / upgrade tables
php artisan pos:setup-code             # one-time code for first setup from another device
php artisan pos:import-sqlite ../data/pos.db   # move version 1 data into MySQL
php artisan pos:admin <email>          # create the console login, or set a new password
php artisan pos:backup                 # SQL backup now (storage/app/backups, newest 60 kept)
php artisan pos:restore <file.sql>     # replace the database with a backup
php artisan schedule:work              # keeps the twice-daily automatic backup running
```

## Tests
Needs a MySQL 8 or MariaDB 10.3+ (XAMPP) database `pos_test` reachable with the `.env` credentials.
```
php artisan test
```
`tests/fixtures/make_golden.py` and `make_v1_sample.py` regenerate the fixtures from the Python version.
