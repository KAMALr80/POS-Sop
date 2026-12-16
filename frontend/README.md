# Kirana POS v2: web app (Next.js)

The screens for the counters, the owner and the customer display. All data comes from the Laravel API in
`../backend`; this app holds no business rules of its own beyond showing live totals while a bill is built
(the server recalculates every bill).

## Run

Needs Node.js 20.11 or newer and the API running (see `../backend/README.md`).

```bash
npm install
# development, with the API on port 8001
API_URL=http://127.0.0.1:8001 npm run dev        # Windows PowerShell: $env:API_URL="http://127.0.0.1:8001"; npm run dev
# production
npm run build
API_URL=http://127.0.0.1:8000 npm start
```

With Docker, `../docker-compose.yml` builds this app (see `Dockerfile`); on Windows without Docker,
`../windows/start.bat` runs `node server.mjs` for you (see the root `README-v2.md`).

Open http://localhost:3000 on the server computer, or `http://<server-ip>:3000` on any counter, tablet or
phone on the shop network. `PORT` and `HOST` change where it listens. No internet is needed: fonts are
bundled and nothing loads from a CDN.

## How it fits together

- `server.mjs` starts Next.js. It removes any `X-Forwarded-*` header a browser sends, so the API sees the
  real address of each device (login throttling, first-run setup without a code only on the server computer).
  This is why the app runs with `node server.mjs` and not `next start`.
- `src/app/api/[...path]/route.ts` passes every `/api/*` call to `API_URL`, so each device opens one
  address. `API_URL` is read at request time.
- The login token is kept in `localStorage` (`pos_session`) and sent as a Bearer token. The cart lives in
  `localStorage` (`pos_cart`) with its idempotency key, so a refresh or power cut does not lose the bill
  and a retried payment cannot create a second bill.
- Money is integer paise and quantities integer thousandths, as in the API. Typed amounts are parsed digit
  by digit (`src/lib/money.ts`), never through floating point.
- The customer display (`/display`) follows the billing tab through `localStorage` and a
  `BroadcastChannel`; open it on a second screen of the billing computer.
- Owner-only buttons are hidden for cashiers, but the API enforces every permission on its own.

## Keyboard (billing)

| Key | Action |
| --- | --- |
| F2 | Scan or search an item (Enter adds the exact barcode, else the first match) |
| F9 | Payment (Enter creates the bill) |
| F4 | Put the bill on hold |
| Esc | Close the receipt and start the next bill |

## Checks

```bash
npm run lint
npx tsc --noEmit
npm run build
```

Stack: Next.js 16 (App Router, Turbopack), React 19, TypeScript strict, Tailwind CSS 4, shadcn/ui,
TanStack Query 5, Recharts 3.
