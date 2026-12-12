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

> The email account and Firestore backups described in the first version of this phase were replaced by
> backups to each shopkeeper's own Google Drive: see **Google Drive backup** below.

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
  - Forgot the owner PIN: the recovery code, or the Google account the shop backs up to.
- Database schema v6 (staff, audit log, who-did-what on existing tables; existing data unchanged). Staff and
  their PIN hashes are part of backups; who is signed in on a phone is not.

## Google Drive backup (each shopkeeper's own Drive)

**One-time step after updating:**

```powershell
npx expo install @react-native-google-signin/google-signin expo-network
npm install fflate
```

Then build the APK again (`scripts\build-apk.ps1`). Google sign-in is native code: it works in the APK, not in Expo Go
(there the Backup screen explains this; everything else still runs in Expo Go).

- **Settings → Google Drive backup → Continue with Google.** The shopkeeper picks their Google account and allows
  "See, create and delete its own configuration data in your Google Drive". The app can only use its own hidden folder
  (`appDataFolder`); it can't see any other file in their Drive. Backups use the shopkeeper's own Drive space
  (15 GB free per Google account), so they cost you nothing.
- Right after connecting the app asks **how often to back up**: every day, every week, or only when they tap
  "Back up now". It can be changed on the same screen, with an **Only on Wi-Fi** switch for automatic backups.
- **What is backed up:** the whole SQLite database (made with `VACUUM INTO` while the app keeps running), with the
  settings and a short summary stored inside it, gzip-compressed (a shop database shrinks to about a quarter).
  Google's MD5 checksum is compared with the phone's before a backup counts as done.
- **The newest 3 backups are kept.** Older ones are deleted only after a new one is safely in Drive. An upload cut off
  halfway is never offered for restore and is cleaned up later.
- **Automatic backups** run a few seconds after the app opens or comes back to the front, when one is due (Android
  stops background work, so there is no timer while the app is closed). A failed automatic backup waits an hour before
  trying again and its reason is shown on the Backup screen. A phone with no products, sales or customers never backs
  up by itself, so a new phone can't push a real backup out before it has been restored.
- **New phone:** install the APK, connect the same Google account, tap **Restore latest backup** (or any of the 3).
  The backup is downloaded, checked, and loaded in one database transaction: if anything fails nothing changes.
  Backups from older app versions load into the current tables. The usual safety steps apply (type RESTORE, the
  current data is saved on the phone first). Who is signed in (staff PIN) is not part of a backup.
- **Disconnect** keeps the backups in Drive. **Delete all backups** removes them from Drive, removes the Firebase
  note and the app's access to the Google account (this is also the in-app deletion Google Play asks for).
- **Firebase is optional.** If the Firebase settings are in `.env`, the app also signs in to Firebase with the same
  Google account and keeps one small note per shop at `users/{uid}` (email, shop name, date and size of the last
  backup, phone, app version), so you can see in the Firebase console that shops are backing up. The data itself
  never goes to Firebase. Paste the new `firebase/firestore.rules` into Firestore → Rules → Publish.
- Backup files (Export & backup) still work exactly as before, with or without Google.

### Google Cloud setup (once, about 15 minutes, free)

Use the Google Cloud project that came with your Firebase project (same name), so there is one project for both.

1. **Firebase console → Build → Authentication → Sign-in method → Add new provider → Google → Enable**, choose a
   support email, **Save**. Open the Google provider again and expand **Web SDK configuration**: copy the
   **Web client ID** (ends in `.apps.googleusercontent.com`) into `.env` as `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
   (Without Firebase: Google Cloud console → APIs & Services → Credentials → Create credentials → OAuth client ID →
   Web application, and copy its client ID.) You can turn off the old Email/Password provider.
2. **Turn on the Drive API:** https://console.cloud.google.com → pick the project → **APIs & Services → Library**,
   search **Google Drive API**, **Enable**.
3. **Consent screen:** **Google Auth Platform** (APIs & Services → OAuth consent screen). Branding: app name
   Dukaan360, support email, and the privacy policy link. Audience: **External**. **Data access → Add or remove
   scopes**: tick `.../auth/drive.appdata` (listed as non-sensitive, so no Google security review is needed) and Save.
   While the app is in **Testing**, add every Gmail that will try it under **Audience → Test users** (up to 100).
   Before giving the app to shopkeepers, press **Publish app** on the Audience page.
4. **Android client (the APK's fingerprint):** build the APK once, then in PowerShell from the project folder:

   ```powershell
   & "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -list -v -keystore android\app\debug.keystore -alias androiddebugkey -storepass android -keypass android
   ```

   Copy the **SHA1** line. Google Cloud → **Credentials → Create credentials → OAuth client ID → Android**:
   package name `com.waseem.dukaan360`, paste the SHA-1, **Create**. (The build script regenerates the `android`
   folder from Expo's template each time, and the template's debug key doesn't change, so this is a one-time step
   until the Play release, which adds the Play signing key's SHA-1 as a second Android client.)
5. Build the APK again (the `.env` value is read at build time), install it, open **Settings → Google Drive backup**.

**If it doesn't work:**
- "Google sign-in is not set up for this app yet (SHA-1 or web client ID)": the Android client's package name or
  SHA-1 doesn't match the APK, or `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is not the **Web** client's ID.
- Google shows "Access blocked" or "app has not completed the verification process": add that Gmail as a test user
  (step 3) or publish the app.
- "The Google Drive API is not turned on": step 2.
- If Expo shows "Component auth has not been registered yet" (Firebase), create `metro.config.js` with:

  ```js
  const { getDefaultConfig } = require('expo/metro-config');
  const config = getDefaultConfig(__dirname);
  config.resolver.sourceExts.push('cjs');
  config.resolver.unstable_enablePackageExports = false;
  module.exports = config;
  ```

### Google Play requirements

- **Privacy policy**: edit `docs/privacy-policy.html` (fill in the [brackets]), host it (GitHub Pages works) and
  put its address in Play Console → App content → Privacy policy, on the consent screen (step 3) and in `.env` as
  `EXPO_PUBLIC_PRIVACY_URL`.
- **Data deletion**: in-app deletion is built in (Delete all backups). Play also asks for a web link: edit and host
  `docs/delete-account.html` and give that address in App content → Data safety.
- **Data safety form** (suggested answers, check them against your release): data is encrypted in transit; users
  can request deletion; collected: Personal info → Email address and Name (account management, only when Google
  Drive backup is connected); the shop data itself is stored in the user's own Google Drive, not on your servers;
  not shared with third parties; no ads; no analytics.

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
- `.env` is read at build time: without `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` the APK works but the Google Drive backup
  screen says it is not set up.
- The APK is signed with the standard Android debug key: fine for your phones and testers, and each new build
  installs over the old one. Uninstall any older copy that came from a different build first.

## Google Play bundle (.aab)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-apk.ps1 -Release
```

- The first time it creates your **upload key** in `credentials\dukaan360-upload.keystore` and asks you to choose
  a password. **Back up that file and the password** (Google Drive and a USB stick): every update must be signed
  with the same key. If it is ever lost, Play Console → App integrity → "Request upload key reset".
- Every `-Release` build raises `android.versionCode` in `app.json` by 1 (Play refuses a number it has seen).
  `-KeepVersionCode` rebuilds with the same number. Change `version` (e.g. 1.0.1) yourself for each update users see.
- Output: `Dukaan360-<version>-<versionCode>.aab` in the project folder, plus the key's SHA-1 printed at the end.
- Upload it in Play Console → Test and release → Testing → Closed testing → Create new release.
- After the first upload, copy the **App signing key** SHA-1 from Play Console → Test and release → App integrity
  and add it as one more Android OAuth client in Google Cloud (same package name), or Google sign-in fails for
  people who install from Play.

## Next phases

8. Bluetooth thermal printers (ESC/POS) and cash drawer kick.
9. Sync across devices and Play Store release.
