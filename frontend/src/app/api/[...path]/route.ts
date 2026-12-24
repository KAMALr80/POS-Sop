/**
 * Same-origin proxy to the Laravel API, so the shop opens one address (this server) on every
 * counter. API_URL is read at request time, so a Docker image works on any network.
 */
import type { NextRequest } from "next/server";

const API_URL = () => (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

const PASS_REQUEST = ["authorization", "content-type", "accept"];
const PASS_RESPONSE = ["content-type", "content-disposition", "cache-control", "retry-after"];

/**
 * The device that sent the request. server.mjs drops any X-Forwarded-For the browser sent, so
 * Next.js fills it from the socket. IPv4 arrives as "::ffff:192.168.1.5" on a dual-stack socket.
 */
function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  const last = fwd.split(",").map((s) => s.trim()).filter(Boolean).pop() ?? "";
  return last.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");
}

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = `${API_URL()}/api/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const headers = new Headers();
  for (const h of PASS_REQUEST) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  // only the real socket address goes on; anything the browser claimed is dropped
  const ip = clientIp(req);
  if (ip) headers.set("x-forwarded-for", ip);
  headers.set("accept", "application/json");

  let res: Response;
  try {
    res = await fetch(url, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return Response.json(
      { error: "The POS server is not answering. Check that the API is running on the server computer." },
      { status: 502 },
    );
  }
  const out = new Headers({ "cache-control": "no-store" });
  for (const h of PASS_RESPONSE) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}

export { forward as GET, forward as POST, forward as PUT, forward as DELETE };
