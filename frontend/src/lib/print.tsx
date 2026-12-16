"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useIsClient } from "./client";

/**
 * Printing: render a React node into #print-area (the only thing @media print shows),
 * set the page size, call window.print(), then clear.
 */
type Job = { node: React.ReactNode; pageCss: string; id: number } | null;
let job: Job = null;
const subs = new Set<() => void>();
const set = (j: Job) => {
  job = j;
  subs.forEach((s) => s());
};

export function printNode(node: React.ReactNode, pageCss: string) {
  set({ node, pageCss, id: Date.now() });
}

/** @page rule for receipts: thermal rolls are 58 or 80 mm wide, A4 for laser printers. */
export function receiptPage(paper: string): string {
  return paper === "A4" ? "@page { size: A4; margin: 12mm; }" : `@page { size: ${paper}mm auto; margin: 2mm; }`;
}

export function PrintHost() {
  const current = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => job,
    () => null,
  );
  const target = useIsClient() ? document.getElementById("print-area") : null;
  useEffect(() => {
    if (!current) return;
    const style = document.createElement("style");
    style.textContent = current.pageCss;
    document.head.append(style);
    // let the portal paint (barcodes render in effects) before the dialog opens
    const t = window.setTimeout(() => {
      window.print();
      style.remove();
      set(null);
    }, 150);
    return () => window.clearTimeout(t);
  }, [current]);
  if (!current || !target) return null;
  return createPortal(<div key={current.id}>{current.node}</div>, target);
}
