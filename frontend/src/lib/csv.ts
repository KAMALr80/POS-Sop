import { saveBlob } from "./api";

type Cell = string | number | null | undefined;

/** CSV that Excel opens correctly (BOM, CRLF) and that cannot run formulas. */
export function downloadCsv(name: string, heads: string[], rows: Cell[][]) {
  const cell = (v: Cell) => {
    let s = String(v ?? "");
    if (/^[=+\-@]/.test(s) && Number.isNaN(Number(s))) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = "﻿" + [heads, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  saveBlob(name, new Blob([text], { type: "text/csv;charset=utf-8" }));
}

/** Parse CSV text into objects keyed by the header row (lower case, spaces to _). */
export function parseCsv(text: string): Record<string, string>[] {
  const out: string[][] = [[]];
  let cur = "";
  let q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out[out.length - 1].push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      out[out.length - 1].push(cur);
      cur = "";
      out.push([]);
    } else cur += ch;
  }
  out[out.length - 1].push(cur);
  const [head, ...body] = out.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  const keys = head.map((k) => k.trim().toLowerCase().replace(/ /g, "_"));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}
