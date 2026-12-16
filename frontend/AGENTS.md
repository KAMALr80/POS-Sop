<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Kirana POS v2 web app: project notes

- The Python app in the repository root is the specification; the Laravel API in ../backend enforces every
  rule and permission. This app only displays and collects input.
- Money is integer paise, quantity integer thousandths. Parse typed numbers with `toPaise` / `toMilli`
  (src/lib/money.ts); never use floats for money.
- Run with `node server.mjs` (`npm run dev` / `npm start`), not `next start`: it strips spoofable
  X-Forwarded-* headers before Next.js fills X-Forwarded-For from the socket.
- No network fonts or scripts: the shop runs on a LAN without internet.
- Browser-only state (localStorage) is read with `useSyncExternalStore` (src/lib/client.ts, cartStore),
  not set from effects; the react-hooks lint rules enforce this.
- When a page is built, add its path to `BUILT` in src/components/nav.ts.
- Checks: `npm run lint`, `npx tsc --noEmit`, `npm run build`.
- Charts: use src/components/charts.tsx. Series colours are `--series-1..4` in globals.css, checked for
  colour-blind separation in light and dark; keep their order (cash is always series 1).
- Formatting: Prettier with .prettierrc.json (print width 160, like the rest of the code).
