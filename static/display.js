"use strict";
/* Second screen facing the customer. Open on the billing computer; it follows the current cart. */
const money = p => "₹" + (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });
const el = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
function draw() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem("pos_display")); } catch {}
  const lines = (d && d.lines) || [];
  document.getElementById("shop").textContent = (d && d.shop) || "Welcome";
  const table = document.createElement("table");
  for (const l of lines) {
    const tr = document.createElement("tr");
    tr.append(el("td", l.name), el("td", `${l.qty} ${l.unit} × ${l.price}`), el("td", money(l.amount)));
    table.append(tr);
  }
  document.getElementById("lines").replaceChildren(lines.length ? table : el("p", "Welcome! Your items will appear here."));
  document.getElementById("total").textContent = lines.length ? "Total " + money(d.total) : "";
  const box = document.getElementById("qr");
  box.replaceChildren();
  if (lines.length && d.upi && d.total > 0) {
    const qr = qrcode(0, "M");
    qr.addData(unescape(encodeURIComponent(`upi://pay?pa=${encodeURIComponent(d.upi).replace("%40", "@")}&pn=${encodeURIComponent(d.shop.slice(0, 50))}&am=${(d.total / 100).toFixed(2)}&cu=INR`)));
    qr.make();
    const img = document.createElement("img");
    img.src = qr.createDataURL(5, 20);
    img.alt = "UPI QR code";
    box.append(img, el("p", "Scan to pay by UPI"));
  }
}
window.addEventListener("storage", draw);
draw();
