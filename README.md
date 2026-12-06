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

## Phase 5 (reports, expenses, cash drawer, export and backup)

**One-time step after updating:** Phase 5 uses two more Expo modules. In the project folder run

```
npx expo install expo-file-system expo-document-picker
```

- **Themed confirm dialogs** replace every system alert: clay/glass card, Material motion, clear destructive
  buttons, screen-reader announcements, Android back closes it. Risky actions (restore) ask you to type a word first.
- **Reports** for today, yesterday, this week, last 7 days, this month, last month, last 30 days, this year or any
  dates: net sales, gross profit and margin, expenses, net profit; sales and profit chart by day or month; money in
  and out by payment method; profit by product (sort by profit, sales or quantity), by category and by customer;
  tax by rate. Share as an A4 PDF or the product profit as CSV. Returns are netted off.
- **Expenses**: rent, electricity, salaries, tea and so on, with quick categories (your own categories are learnt),
  payment method, paid to, note and date (today, yesterday or any day). Totals by category; they reduce net profit.
- **Cash drawer shifts** (switch in Settings): open with the cash float, see what should be in the drawer (cash
  sales, account payments, supplier payments, refunds, expenses, cash put in or taken out), close with a count and
  see short / over. X report while open, Z report when closed; print or share as PDF.
- **Export**: CSV for sales bills, sold items, purchases, expenses, account payments, stock movements, products
  with stock value, and customers/suppliers with balances. Opens in Excel and Google Sheets (UTF-8, so Urdu and
  Arabic names work).
- **Backup file**: one file with all data and settings; save it to Google Drive or send it to yourself. Restore
  replaces all data (a copy of the current data is kept on the phone first). The same format will be used for the
  cloud backup with your account. Home reminds you when there has been no backup for a week.
- Database schema v5 (new tables for expenses, shifts and cash moves; existing data unchanged).

## Phase 6 (account, cloud backup, staff and app lock)

**One-time step after updating:** `npx expo install firebase`. The account needs a Firebase project (below); without
one the app works exactly as before and the Account screen says the cloud isn't set up.

- **Account (optional)**: create an account or sign in with email and password, email verification, "forgot
  password", sign out. The app never requires an account.
- **Cloud backup**: "Back up now" plus an automatic daily backup while signed in. Backups are split into pieces
  that fit Firestore, checked with a checksum when downloaded, and only the newest 5 are kept. Restore any of
  them (same safety steps as a file restore: type RESTORE, current data saved first).
- **Delete account in the app** (Google Play rule): password, then type DELETE. Removes every cloud backup and the
  sign-in; data on the phone stays.
- **Staff & PINs** (Settings → Staff & PINs, off by default): the owner turns it on with a PIN and gets a recovery
  code to write down. Add managers and cashiers, each with their own PIN and colour.
  - Lock screen: tap your name, enter your PIN. 5 wrong PINs: a 30 s wait, doubling up to 15 min.
  - The app locks after it has been in the background for a chosen time (straight away, 1, 5, 15 min, never),
    or from the lock button on Home.
  - Roles: owner (everything), manager (no staff, settings or backup), cashier (sell, orders, receive payments,
    cash drawer, labels). Owner switches: cashiers can give discounts, cashiers can take returns.
  - Anything a person isn't allowed to do can be approved on the spot with a manager's or the owner's PIN
    (discounts, price changes, returns, paying out, write-offs, locked screens). Approvals are logged.
  - Every sale, payment, purchase, return, expense, stock change and shift records who made it. Receipts say
    "Served by"; Reports has a Staff tab; the Staff screen shows an activity log.
  - Forgot the owner PIN: the recovery code, or the account password if signed in.
- Database schema v6 (staff, audit log, who-did-what on existing tables; existing data unchanged). Staff and
  their PIN hashes are part of backups; who is signed in on a phone is not.

### Firebase setup (once, about 10 minutes, free Spark plan)

1. Go to https://console.firebase.google.com, **Create a project** (e.g. "dukaan360"). Google Analytics is not needed.
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
3. **Build → Firestore Database → Create database**, pick a location near your users (for Pakistan:
   `asia-south1`, Mumbai), start in **production mode**. Open the **Rules** tab, replace everything with the
   contents of `firebase/firestore.rules` and **Publish**.
4. **Project settings (gear) → General → Your apps → Web (</>)**, give it a name, **Register app**. Copy the
   `firebaseConfig` values.
5. In the project folder copy `.env.example` to `.env` and paste the values. `.env` is in `.gitignore`.
6. Run `npx expo install firebase`, then `npx expo start --clear`. Open Settings → Account & cloud backup.

If Expo shows "Component auth has not been registered yet", create `metro.config.js` with:

```js
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push('cjs');
config.resolver.unstable_enablePackageExports = false;
module.exports = config;
```

### Google Play requirements for the account

- **Privacy policy**: edit `docs/privacy-policy.html` (fill in the [brackets]), host it (GitHub Pages works) and
  put its address in Play Console → App content → Privacy policy, and in `.env` as `EXPO_PUBLIC_PRIVACY_URL`.
- **Account deletion**: in-app deletion is built in. Play also asks for a web link: edit and host
  `docs/delete-account.html` and give that address in App content → Data safety.
- **Data safety form** (suggested answers, check them against your release): data is encrypted in transit; users
  can request deletion; collected: Personal info → Email address and Name (account management), Financial info →
  Purchase history and Other financial info, Personal info → Name and Phone number of the shop's own customers
  (all "app functionality", only when the user backs up); not shared with third parties; no ads; no analytics.

## Phase 7 (dark mode and Urdu)

- **Dark mode**: Settings → Appearance & language → Same as phone, Light or Dark. Dark clay is warm charcoal,
  not grey, so terracotta and teal keep their warmth; highlights become a faint glow and shadows go near-black.
  Barcodes and printouts always stay dark on white so scanners and printers read them.
- **Urdu (اردو)** with a right-to-left layout: every screen, dialog, toast and error is translated, icons that
  point back or forward are mirrored, and sliding pieces (tab bar, switches, segmented controls) move the right way.
  Urdu uses the phone's Urdu font with taller lines; numbers stay in Nunito. Product and customer names stay as typed.
  The onboarding welcome screen has an English | اردو switch.
- **Urdu receipts, invoices, statements, reports and shift reports**: `dir="rtl"`, an Urdu font, and numbers and
  codes kept whole (`<bdi>`). Settings → Appearance & language → Receipts and printouts: same as the app, always
  English or always Urdu (applies at once, no restart).
- Changing theme or language **restarts the app for a second** (styles are built once for speed, and React Native
  only flips to right-to-left on a restart). Data, cart and sign-in are untouched. In "Same as phone" mode, if the
  phone switches dark mode while the app is open, it offers the restart.
- How translation works: English text is the key (`t('Sale saved')`, `tn('{count} item', '{count} items', n)`),
  so a missing translation shows English, never a key name. Dictionary: `src/i18n/ur/part1.ts` to `part7.ts`.
  `npx tsx scripts/i18n-keys.ts` lists any text without Urdu (`--unused` lists stale entries); a test fails if any
  is missing or a `{placeholder}` doesn't match.
- **Before release, have a native Urdu speaker read the translation** (run the app in Urdu, and read the
  `ur/part*.ts` files). They are written in everyday shop Urdu (بل، کھاتہ، ادھار، اسٹاک).
- Right-to-left in **Expo Go**: Expo Go remembers the direction for itself, so other projects you open in Expo Go
  will also be right-to-left until you switch Dukaan360 back to English. A development build doesn't have this.
- Also fixed: on A4 invoices the number column headings now line up with their figures.

## Installable APK (for your phone, without Expo Go)

Run in PowerShell from the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-apk.ps1
```

- It generates the Android project, builds a release APK and saves it as `Dukaan360-<version>.apk` in the project
  folder. Send it to your phone and tap it to install (allow "Install unknown apps" when asked).
- Add `-Install` to install straight onto a phone connected by USB with USB debugging on.
- Default build is for arm64 phones (practically every phone from the last 7 years). Add `-AllArchitectures` for
  very old phones or emulators.
- The first build downloads Gradle and libraries and takes 10 to 20 minutes; later builds are a few minutes.
- The script maps the folder to a temporary drive letter, because the Android native build breaks on the space in
  "Mobile Apps" and on long Windows paths. The mapping is removed at the end.
- `.env` is read at build time: without it the APK works but Account and cloud backup say they are not set up.
- The APK is signed with the standard Android debug key: fine for your phones and testers, and each new build
  installs over the old one. Uninstall any older copy that came from a different build first. Google Play needs a
  private upload key, which comes with the release phase.

## Next phases

8. Development build: Bluetooth thermal printers (ESC/POS), cash drawer kick, Google sign-in.
9. Sync across devices and Play Store release.
