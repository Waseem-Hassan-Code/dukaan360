# Dukaan360

Point of sale, inventory and wholesale app for shops, built with Expo (SDK 58, React Native 0.88, Expo Router).
Everything is stored on the device (SQLite) and works offline.

## First run (Windows)

```powershell
cd "D:\Mobile Apps\dukaan360"
npm install
npm run setup        # installs the Expo modules at SDK 58-compatible versions
npx expo start       # scan the QR code with Expo Go
```

`npm run setup` runs `npx expo install …` for every native module the app uses, then `npx expo install --fix`,
so versions always match the installed Expo SDK.

Checks:

```powershell
npm run typecheck    # tsc
npm test             # engine + database tests (Node's built-in test runner and node:sqlite, needs Node 22.13+)
```

Expo Go is enough for everything in Phase 1 (camera scanning, printing, PDF sharing, haptics, sound).

## Phase 1 (this build)

- **Design system**: claymorphism surfaces (CSS `box-shadow` with inset highlights, drawn natively by RN 0.76+), Nunito,
  warm terracotta/teal palette. `src/theme`.
- **Motion**: Material Design 3 durations and easing curves (`src/theme/motion.ts`), springs for direct manipulation,
  staggered list entrances capped at 10 items, platform-native screen transitions, and the system *Reduce motion*
  setting is respected everywhere (Reanimated `ReduceMotion.System` plus `useReducedMotion` for loops and count-ups).
- **Onboarding**: shop name, currency (153 ISO currencies, default from the phone's region), tax, optional demo data.
- **Products**: barcode (scan, type, or generate an in-store EAN-13 in the GS1 200–299 range), SKU, category, unit,
  cost/retail/wholesale prices, bulk tier quantity, per-product tax, stock tracking, reorder level, stock adjustments
  with reasons and a movement history.
- **Sell (POS)**: product grid with categories and search, retail/wholesale switch, camera scanner (continuous),
  Bluetooth/USB keyboard scanners, line edits (qty, custom price, discount), cart discount, hold/resume sales,
  tablet layout with the cart beside the grid.
- **Checkout**: cash (quick-cash amounts, change due), card, mobile wallet, bank transfer, other; customer name and note.
- **Receipts**: on-screen receipt, system printing, 80 mm PDF sharing.
- **Dashboard**: today's sales, average sale, profit, wholesale share, 7-day chart, stock alerts, top sellers.
- **Sales history**: by day with totals and search.

### Pricing rules

- Money is stored as integers in thousandths of the currency unit (`src/lib/money.ts`), rounded to the shop's decimals.
- Wholesale sale: wholesale price whenever the product has one.
- Retail sale: wholesale price once the line quantity reaches the product's "from quantity" (bulk tier).
- Cart discounts are spread across lines so tax is computed on the discounted amount.
- Tax can be added at checkout (exclusive) or included in prices (inclusive).

## Phase 2 (credit, purchases, business type, glass)

- **Business type** at registration (and in Settings): shop / convenience store, wholesale shop, or distribution
  agency with the brands it distributes (e.g. Nestlé, Sufi). Sets defaults: wholesale prices at the till for
  wholesalers and distributors, "Shops" instead of "Customers" for distributors, brands on bills.
- **Ledger tab**: customers and suppliers (an account can be both), each with one running balance.
  Totals to receive and to pay, search, opening balances, credit limits, retail/wholesale price tier per customer.
- **Credit sales**: choose a customer in the cart or at checkout; receive the full bill, part of it, the bill plus
  old balance, or nothing. Receipts show bill total, previous balance, total due, paid now and balance due.
- **Purchases**: stock received from any supplier, paid in full, part or on credit; adds stock, updates cost to the
  weighted average, and carries the unpaid part into the supplier's next bill. Scan or search items.
- **Payments**: money received or paid outside a bill (cash, card, mobile wallet, bank, cheque), with notes.
- **Account statement** PDF, WhatsApp/SMS balance reminder, call button; long-press to delete a mistaken payment.
- **Activity tab**: sales, purchases and payments by day, with money in/out and sold-on-credit totals.
- **Glass finish**: ambient colour backdrop, frosted translucent cards with a light rim and sheen, frosted tab bar,
  sheets, toasts and bottom bars. No blur library, so it looks the same on every Android phone.
- Database schema v2 migrates existing data automatically on first launch.

Balance rule (same for customers and suppliers): balance > 0 means they owe you, < 0 means you owe them.
A sale adds its total and subtracts what was received; a purchase subtracts its total and adds what was paid.

## Phase 3 (returns, A4 documents, orders)

- **Customer returns** from a receipt (only what is left on the bill can come back) or without a bill. Each item can
  go back on the shelf or be marked damaged (not restocked). Walk-in customers are refunded in full; account
  customers can get cash back, have it taken off their balance, or a mix. Revenue and profit are reduced.
- **Returns to suppliers** from a purchase or without one: stock goes down and the amount comes off what you owe
  (or the supplier refunds cash).
- **Credit notes / debit notes** as A4 PDFs.
- **A4 invoices** from any receipt, with "Bill to", item table (discount and tax columns when used), previous
  balance / total due / paid / balance due for account customers, your payment details and terms, signature lines.
- **Quotations and orders**: build the cart in Sell, then "Save as quotation or order" (delivery date or validity,
  note). Orders & quotes screen with status (open, delivered/accepted, cancelled), due/overdue badges, area filter,
  open order value. "Deliver and bill" / "Turn into a sale" loads the items into Sell (booked prices kept), and
  completing the sale marks the order delivered. A4 PDF for quotations and sales orders.
- **Areas / routes** on accounts, with filters on the Ledger and Orders screens.
- Settings: payment details and terms for A4 documents, quotation validity, order/quote/return numbering.
- Database schema v3 (rebuilds the ledger table to add return entries; existing data is copied over).

## Phase 4 (cartons, expiry, stock counts, labels)

- **Cartons and packs**: each product can have bigger units (Carton of 24, Box of 12, Dozen) with their own barcode
  and price (empty = units × unit price). Stock is always kept in the base unit.
  - Scanning a carton's barcode adds a carton; product tiles have a "+ Carton" button; the line editor switches a
    line between piece and carton.
  - Purchases can be entered by the carton: stock goes up by the pieces inside, cost is worked out per piece.
  - Orders, invoices and returns keep the unit (returning 1 carton puts 24 pieces back).
  - Stock shows as "2 Carton + 5 pc".
- **Batches and expiry dates** (switch per product): purchase lines ask for batch no. and expiry
  (31/03/2027, 03/2027 and 3/27 all work). Sales, write-offs and count shortages take stock from the batch that
  expires first. Supplier returns come out of that purchase's batch.
  - Expiry alerts screen (expired / 7 / 30 / 90 days) with value at cost; alert on Home and the Stock tab.
  - Batch actions: edit number/date, write off as damaged/expired, return to supplier.
- **Stock counts**: count everything or one category. Each scan adds one (a carton's code adds the carton), or type
  cartons + loose pieces. Shows match / short / extra and the value at cost; "Apply" corrects only the counted
  products and records each difference. Counts can run while you keep selling.
- **Labels**: barcode and price stickers on A4 sheets (24, 21, 40 or 65 per sheet, with "start at label" for
  part-used sheets) or 50 × 30 / 40 × 25 mm rolls for label printers. EAN-13 when valid, Code 128 otherwise.
  Items without a barcode can get in-store codes in one tap. Fill from a purchase ("Print labels"), a product, or
  scanning. Print or share as PDF.
- Settings: expiry warning window, stock count numbering, label paper and contents.
- Fix: delivery and validity dates no longer show a day early in time zones west of UTC.
- Database schema v4 (new tables for packs, batches and counts; existing data unchanged).

## Next phases

5. Reports: sales, profit, tax, cash-drawer shifts, expenses, CSV/PDF export.
6. Staff and security: PIN logins and roles, backup/restore, Bluetooth thermal printers, languages and RTL, dark mode.
7. Cloud sync and Play Store release.
