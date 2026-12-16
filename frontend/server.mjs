// Starts the POS web app on the shop network.
//
//   node server.mjs --dev    development (hot reload)
//   node server.mjs          production (run `npm run build` first)
//
// Why a custom server: Next.js only fills X-Forwarded-For from the socket when the browser did not
// send one. The API trusts that header to know which device is asking (login throttling, first-run
// setup from the server computer), so any X-Forwarded-* a browser sends is removed here first.
// Next.js then sets X-Forwarded-For to the real socket address and /api/[...path] passes it on.
import { createServer } from "node:http";

const dev = process.argv.includes("--dev");
process.env.NODE_ENV ??= dev ? "development" : "production";
const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST || undefined; // all network interfaces, so other counters can connect

const { default: next } = await import("next");
const app = next({ dev, dir: import.meta.dirname });
const handle = app.getRequestHandler();
await app.prepare();

const SPOOFABLE = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "x-real-ip", "forwarded"];

createServer((req, res) => {
  for (const h of SPOOFABLE) delete req.headers[h];
  void handle(req, res);
}).listen(port, host, () => {
  console.log(`> POS web app ${dev ? "(development) " : ""}on http://localhost:${port}  (API: ${process.env.API_URL ?? "http://127.0.0.1:8000"})`);
});
