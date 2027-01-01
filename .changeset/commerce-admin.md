---
"@vamos-ui/commerce-admin": minor
---

New package `@vamos-ui/commerce-admin` (FSL-1.1-ALv2): the store admin that mounts into `@vamos-ui/builder`. `commerceAdmin()` adds `/admin/api/commerce/*` routes for products and variants, stock, orders (status flow, notes, tracking, refunds, cancel with void/refund + restock), returns, coupons, shipping rules, settings, CSV exports, invoices, marketplace sync and a secret-protected cron. `commerceAdminUi()` adds the screens (overview, orders, product editor with a variants matrix, inventory, returns, coupons, shipping, settings, marketplaces, invoices). `./integrations` ships QNB e-Arşiv, Trendyol, Hepsiburada and Geliver adapters plus iyzico/PayTR refunders.
