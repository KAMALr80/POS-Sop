# Kirana POS

Kirana / general store ke liye offline POS: billing, GST, stock, purchase, udhaar khata, reports aur kai counter. Sirf Python chahiye, koi `pip install` nahi.

## Features
- Barcode billing, loose maal, discount, Cash / UPI / Card / Udhaar, bill hold, return (credit note)
- GST tax invoice / bill of supply, HSN summary, 58mm / 80mm / A4 print
- Stock, purchase, supplier khata, udhaar khata, WhatsApp reminder
- Dashboard, reports, gross aur net profit
- Galla (shift) khulna-band hona aur farak, roz ke kharche
- Payment screen par amount wala UPI QR
- Kya mangana hai (bikri ke hisaab se), expiry alert
- Owner / cashier login, audit log, roz ka backup

## Code ka dhaancha
| File | Kaam |
|---|---|
| `server.py` | Web server, login, permissions |
| `logic.py` | Billing, stock, purchase, khata, reports |
| `features.py` | Galla, kharche, dashboard, reorder, expiry, audit |
| `db.py` | SQLite schema, backup |
| `static/` | Screens (plain JavaScript) |
| `tests/` | Automatic tests |

Ek computer **server** hota hai. Baaki counter (computer, tablet, mobile) usi WiFi/LAN par browser se judte hain. Internet ki zaroorat nahi.

## 1. Install (sirf server computer par)
1. https://www.python.org/downloads/ se Python 3 (3.9 ya naya) install karo. Windows par install ke time **"Add python.exe to PATH"** tick karo.
2. GitHub se Code > Download ZIP karke (ya `git clone`) kisi pakki jagah rakho, jaise `D:\pos` (Downloads ya Program Files mein nahi).
3. Windows: `start-windows.bat` double-click. Linux/Mac: `./start.sh`
4. Kaali window mein do address dikhenge. **Is window ko band mat karna.**
5. Server computer par `http://localhost:8000` kholo aur owner account banao.

Computer chalu hote hi POS chale, iske liye `Win+R`, `shell:startup` likho aur us folder mein `start-windows.bat` ka shortcut rakho.

## 2. Doosre counter jodna
- Sab device usi router par hon.
- Server window mein "Doosre counter" wala address (jaise `http://192.168.1.10:8000`) browser mein kholo.
- Windows Firewall pooche to sirf **Private networks** allow karo. Shop ka WiFi Windows mein "Private" set hona chahiye.
- Router settings mein server computer ka IP fix (DHCP reservation) kar do, warna address badal sakta hai.
- Har counter par Settings > "Counter ka naam" alag rakho.

## 3. Pehle din ka setup
1. **Settings:** dukaan ka naam, pata, GSTIN, state, GST type, printer paper.
2. **Settings > Staff:** har cashier ka alag login.
3. **Items:** ek-ek karke, ya CSV se. Format ke liye ek item banao, "CSV export" karo, usi file mein baaki bharo aur import karo. Excel mein barcode column ko **Text** rakho, warna number bigad jata hai.
4. **GST % aur HSN:** har item ka apne CA ya supplier ke bill se confirm karke daalo. Software khud rate nahi lagata.
5. **Udhaar khata:** purane customer "Purana udhaar" ke saath jodo.

## 4. Roz ka kaam
| Key | Kaam |
|---|---|
| F2 | Item search / scan box |
| Enter | Item jodo |
| F9 | Payment |
| F4 | Bill hold |
| Esc | Window band |

- **Barcode scanner:** koi bhi USB scanner jo keyboard ki tarah kaam kare aur scan ke baad Enter bheje.
- **Loose maal:** unit `kg` / `ltr` rakho. Item jodte hi qty box khulta hai (250 gram = 0.25).
- **Return / cancel:** Purane bill > Kholo > Return (sirf owner). Credit note banta hai, bill delete nahi hota.
- **Maal aaya:** Purchase screen. Stock, kharid rate (average) aur supplier khata apne aap update.

## Advance features
- **Galla:** "Galla" screen par din shuru mein opening cash daalo, ant mein gina hua cash. Farak apne aap dikhega aur audit log mein jayega. Har user ka alag galla.
- **UPI QR:** Settings mein UPI ID daalo. QR payment confirm **nahi** karta, apne UPI app mein dekho.
- **Expiry:** purchase entry mein expiry date bharo. 30 din pehle list mein aayega.
- **Mangana hai:** 30 din ki bikri se andaaza, 15 din ke stock ka suggestion.

## 5. Printer
Printer ka driver install karke default banao. Print dialog mein margins "None", headers/footers band.
Bina dialog ke print ke liye Chrome shortcut ke Target ke aakhir mein `--kiosk-printing` jodo (pehle saari Chrome windows band karo).

## 6. Backup aur restore
- Data: `data/pos.db`. Roz ka backup: `data/backups/`.
- Yeh backup usi computer par hai. **Har hafte** Settings > "Backup download" karke pendrive par rakho.
- Restore: server band karo, `data` folder mein `pos.db`, `pos.db-wal`, `pos.db-shm` ko hata kar alag rakho, backup file ko `pos.db` naam se wahan copy karo, server chalu karo.

## 7. Seemayein
- Sirf apne password wale WiFi par chalao. Connection HTTP hai, **internet par expose mat karna** (port forwarding nahi). Customer WiFi alag rakho.
- Sirf shop ke state ka GST (CGST + SGST). IGST, e-invoice, e-way bill aur GST portal par filing nahi hai. HSN CSV apne CA ko do.
- Weighing scale aur cash drawer ka direct connection nahi hai.
- Server computer band = saare counter band. UPS lagana achha rahega.

## Test
`python -m unittest discover -s tests` (asli data ko nahi chhoota).

QR code: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT), `static/vendor/`.
