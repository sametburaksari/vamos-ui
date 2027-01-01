---
"@vamos-ui/react": minor
---

Store core over `DataStore`, in the new `@vamos-ui/react/commerce/server` entry: products with variants, SKUs and SEO fields plus `catalogFromStore` (feeds `priceCart` unchanged); inventory with atomic reservations (compare-and-set, rollback, commit, release, `sweepExpired`), a movements ledger and low-stock list; orders with an enforced status machine, timeline, internal notes, tracking, refunds, filters, public lookup by number + email and `dataOrderStore` (an `OrderStore` for PayTR); returns with a 14-day withdrawal window, restock and exact refund amounts; TR/EN status emails; `InvoiceProvider` and `MarketplaceAdapter` contracts.

`createCheckout` and `createPaytrCheckout` take optional `inventory` and `orders`: stock is reserved on start (409 `out-of-stock`), committed and the order stored as paid on payment (idempotent), released on failure. Without them nothing changes.

`@vamos-ui/react/commerce`: shipping rate rules (`Catalog.shippingRules`: flat, weight or desi tiers, regions, free-over, cash-on-delivery fee; `priceCart(…, { shipping: { method, region, cod } })`, new issue `shipping-unavailable`), optional `sku`/`weight`/`desi` on catalog items (copied to quote lines), and a carrier registry with tracking links for Turkish carriers plus the `CarrierAdapter` interface and `manualCarrier`.

`@vamos-ui/react/payments`: iyzico `refund` (v1), `refundV2` and `cancel` on the client, and PayTR `createPaytrRefund` (`/odeme/iade`).
