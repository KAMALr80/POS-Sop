/**
 * Money is integer paise, quantity is integer thousandths ("milli"), exactly as on the server.
 * Text typed by people is parsed digit by digit, never through floating point.
 */

const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

/** 123456 -> "₹1,234.56" */
export function money(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  return `${sign}₹${inr.format(Math.abs(paise) / 100)}`;
}

/** 123456 -> "₹1,235" (for charts and KPI cards) */
export function moneyShort(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  return `${sign}₹${inr0.format(Math.round(Math.abs(paise) / 100))}`;
}

/** Compact axis labels: ₹1.2L, ₹45k */
export function moneyCompact(paise: number): string {
  const r = paise / 100;
  const a = Math.abs(r);
  if (a >= 1e7) return `₹${(r / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `₹${(r / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `₹${(r / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `₹${Math.round(r)}`;
}

/** 123456 -> "1234.56" (for inputs) */
export function rupeesText(paise: number): string {
  if (!paise) return "";
  const s = (Math.abs(paise) / 100).toFixed(2).replace(/\.00$/, "");
  return (paise < 0 ? "-" : "") + s;
}

/** 1250 -> "1.25" */
export function qtyText(milli: number): string {
  const s = (milli / 1000).toFixed(3).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
}

/**
 * Parse "44.50", "1,250", " 3 " into integer units of 1/scale (scale 100 for paise, 1000 for milli).
 * Returns null for anything that is not a plain decimal. Rounds half up on the first dropped digit.
 */
export function parseDecimal(text: string | number | null | undefined, scale: 100 | 1000): number | null {
  if (text === null || text === undefined) return 0;
  const s = String(text).replace(/[,\s₹]/g, "");
  if (s === "") return 0;
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) return null;
  const digits = scale === 100 ? 2 : 3;
  const frac = (m[3] ?? "").padEnd(digits + 1, "0");
  const value = Number(m[2] || "0") * scale + Number(frac.slice(0, digits)) + (Number(frac[digits]) >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(value)) return null;
  return m[1] === "-" ? -value : value;
}

export const toPaise = (text: string | number | null | undefined) => parseDecimal(text, 100);
export const toMilli = (text: string | number | null | undefined) => parseDecimal(text, 1000);

/** Same as half_up() on the server: a/b rounded, halves up (a >= 0, b > 0). */
export function halfUp(a: number, b: number): number {
  return Math.floor((2 * a + b) / (2 * b));
}

/** Amount of one bill line in paise: qty (milli) x rate (paise), rounded like the server. */
export function lineAmount(qty: number, price: number): number {
  return halfUp(qty * price, 1000);
}

export const LOOSE_UNITS = ["kg", "ltr", "mtr"];

export const UNITS: [string, string][] = [
  ["pcs", "Pieces"],
  ["kg", "Kilogram"],
  ["ltr", "Litre"],
  ["pkt", "Packet"],
  ["dozen", "Dozen"],
  ["mtr", "Metre"],
];

/** Shop-local date "YYYY-MM-DD" */
export function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function monthStart(): string {
  return today().slice(0, 8) + "01";
}

export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** "2026-12-16 14:05:09" -> "16 Dec, 2:05 pm" */
export function when(ts: string | null | undefined, withYear = false): string {
  if (!ts) return "";
  const d = new Date(ts.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}

export function dateText(ymd: string | null | undefined): string {
  if (!ymd) return "";
  const d = new Date(ymd.slice(0, 10) + "T00:00:00");
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** 1 -> "1 day", 4 -> "4 days", 0 -> "Today" */
export function daysText(n: number): string {
  return n === 0 ? "Today" : `${n} ${Math.abs(n) === 1 ? "day" : "days"}`;
}
