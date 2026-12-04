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

## Next phases

2. Wholesale customers: customer accounts with price tiers, credit sales and payments (receivables ledger),
   A4 invoices and quotations, returns/refunds.
3. Purchasing: suppliers, purchase orders, goods received (updates stock and average cost), payables.
4. Inventory depth: pack/carton units with conversions, batches and expiry, stock counts by scanning, barcode labels.
5. Reports: sales, profit, tax, cash-drawer shifts, expenses, CSV/PDF export.
6. Staff and security: PIN logins and roles, backup/restore, Bluetooth thermal printers, languages and RTL, dark mode.
7. Cloud sync and Play Store release.
