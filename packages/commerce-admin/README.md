# @vamos-ui/commerce-admin

The store admin for Vamos UI sites: orders, products and variants, stock, returns, discount codes, shipping, invoices and marketplaces. It mounts into the admin of [`@vamos-ui/builder`](https://www.npmjs.com/package/@vamos-ui/builder) and keeps its data in the same store.

License: [FSL-1.1-ALv2](LICENSE.md). You can use, change and self-host it for your own business or your clients; you cannot offer it as a competing product or hosted service. Each release becomes Apache-2.0 two years after publication.

## Install

Set up `@vamos-ui/builder` first, then:

```bash
pnpm add @vamos-ui/commerce-admin
```

```ts
// where you call createAdminApi()
import { commerceAdmin } from "@vamos-ui/commerce-admin";

createAdminApi({
  // …store, blobs, registry, mailer
  extensions: [
    commerceAdmin({
      cronSecret: process.env.COMMERCE_CRON_SECRET, // 24+ characters; without it the cron route is off
      refunders: [], // from ./integrations: iyzico and PayTR
    }),
  ],
});
```

```tsx
// app/admin/[[...path]]/admin.tsx
import { commerceAdminUi } from "@vamos-ui/commerce-admin/react";

const extensions = [commerceAdminUi()];
// <AdminApp … extensions={extensions} />
```

```css
/* after @vamos-ui/builder/react/styles.css */
@import "@vamos-ui/commerce-admin/react/styles.css";
```

## Entry points

| Import | What |
|---|---|
| `@vamos-ui/commerce-admin` | `commerceAdmin()`: the API routes under `/admin/api/commerce/*`; `createServices`, `configRepo` |
| `@vamos-ui/commerce-admin/react` | `commerceAdminUi()`: the screens |
| `@vamos-ui/commerce-admin/integrations` | QNB e-Arşiv, Trendyol, Hepsiburada and Geliver adapters, iyzico and PayTR refunds |

## Cron

Call `GET /admin/api/commerce/cron` every few minutes with the header `x-commerce-cron-secret: <secret>` (or `Authorization: Bearer <secret>`). It cancels unpaid orders (after 180 minutes by default), releases expired stock holds, syncs marketplaces and issues invoices when that is switched on.

## Status

Tested against fakes and recorded formats only: the payment refunds, e-invoice, marketplace and carrier adapters have not been run against live accounts yet. Try each one with the provider's test account first.
