# @vamos-ui/commerce-admin

## 0.2.0 — 2027-01-01

### Minor Changes

- 1424cd8: New package `@vamos-ui/commerce-admin` (FSL-1.1-ALv2): the store admin that mounts into `@vamos-ui/builder`. `commerceAdmin()` adds `/admin/api/commerce/*` routes for products and variants, stock, orders (status flow, notes, tracking, refunds, cancel with void/refund + restock), returns, coupons, shipping rules, settings, CSV exports, invoices, marketplace sync and a secret-protected cron. `commerceAdminUi()` adds the screens (overview, orders, product editor with a variants matrix, inventory, returns, coupons, shipping, settings, marketplaces, invoices). `./integrations` ships QNB e-Arşiv, Trendyol, Hepsiburada and Geliver adapters plus iyzico/PayTR refunders.
- 1424cd8: The packages ship compiled JavaScript and type declarations. Their stylesheets carry the Tailwind v4 `@source` lines, so importing `@vamos-ui/builder/react/styles.css` and the new `@vamos-ui/commerce-admin/react/styles.css` is all the setup the admin screens need.
- 1424cd8: Refunds are sent once: `holdRefund` / `releaseRefundHold` claim a refund on the order before the payment provider is called, so a double click or a parallel request gets a conflict (`RefundInProgressError`) instead of paying the buyer twice. Stock goes back once per order, a shipped and partly refunded order can no longer be cancelled, and a payment that arrives after the unpaid order was cancelled reopens it as paid. Unpaid orders are now cancelled after 180 minutes by default (was 60).

### Patch Changes

- 1424cd8: Admin sidebar: nav items can carry a localized `groupLabel`, so the store group reads "Store" / "Mağaza" instead of the raw id; the store's nav items (overview, orders, products, stock, returns, discount codes, shipping, store settings, marketplaces, invoices) each get their own icon.
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [e3f5f2f]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
- Updated dependencies [1424cd8]
  - @vamos-ui/builder@0.2.0
  - @vamos-ui/react@0.11.0
