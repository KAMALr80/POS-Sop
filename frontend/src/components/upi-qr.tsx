"use client";

import qrcode from "qrcode-generator";
import { useMemo } from "react";
import { cn } from "@/lib/utils";

/** upi://pay link with the amount filled in (same format as version 1). */
export function upiLink(upiId: string, shop: string, paise: number): string {
  return `upi://pay?pa=${encodeURIComponent(upiId).replace("%40", "@")}&pn=${encodeURIComponent(shop.slice(0, 50))}&am=${(paise / 100).toFixed(2)}&cu=INR`;
}

/** QR code drawn as SVG (sharp on screen and on paper). */
export function QrCode({ text, className, label }: { text: string; className?: string; label?: string }) {
  const path = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(unescape(encodeURIComponent(text)));
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg
      viewBox={`-4 -4 ${path.n + 8} ${path.n + 8}`}
      className={cn("rounded-lg bg-white", className)}
      role="img"
      aria-label={label ?? "QR code"}
      shapeRendering="crispEdges"
    >
      <path d={path.d} fill="#000" />
    </svg>
  );
}

export function UpiQr({ upiId, shop, amount, className }: { upiId: string; shop: string; amount: number; className?: string }) {
  if (!upiId || amount <= 0) return null;
  return <QrCode text={upiLink(upiId, shop, amount)} className={className} label={`UPI QR for ₹${(amount / 100).toFixed(2)}`} />;
}
