# @vamos-ui/builder

The page builder core for Vamos UI sites. It runs **inside each site** (no central service): pages, revisions, media, users and the admin API, with all data behind a `DataStore` adapter from `@vamos-ui/react/data` (memory, SQLite, Cloudflare D1, Postgres, Upstash, Workers KV).

License: [FSL-1.1-ALv2](LICENSE.md). You can use, change and self-host it for your own business or your clients; you cannot offer it as a competing product or hosted service. Each release becomes Apache-2.0 two years after publication. Blocks, the renderer and data adapters stay MIT in `@vamos-ui/react`.

## Entry points

| Import | Runs on | What |
|---|---|---|
| `@vamos-ui/builder` | anywhere (no React) | doc operations + undo history, site model + zod schemas, repositories, media (BlobStore, S3/R2, upload checks, image sniffing), password/roles helpers, `createAdminClient`, UI strings (en, tr) |
| `@vamos-ui/builder/server` | Node, edge, Workers, Bun, Deno | `createAdminApi`, `resolvePage`, draft-preview tokens, `sitemapXml`, `robotsTxt`, `llmsTxt`, `mediaHandler` |
| `@vamos-ui/builder/node` | Node only | `fsBlobs(dir, publicBase)` |
| `@vamos-ui/builder/react` | client | `<AdminApp>` (setup, sign in, pages, media, menus, users, settings) and `<PageEditor>`; styles in `@vamos-ui/builder/react/styles.css` |

## Install

```bash
pnpm add @vamos-ui/react @vamos-ui/builder
```

```css
/* app/admin/admin.css (Tailwind CSS v4) — import it in app/admin/layout.tsx */
@import "tailwindcss";
@import "@vamos-ui/react/styles.css";
@import "@vamos-ui/builder/react/styles.css";
```

```tsx
// app/admin/[[...path]]/admin.tsx
"use client";
import { AdminApp } from "@vamos-ui/builder/react";
import { siteRegistry } from "@vamos-ui/react/blocks/registry";

export function Admin({ path }: { path: string }) {
  return <AdminApp basePath="/admin" apiBase="/admin/api" registry={siteRegistry} initialPath={path} />;
}
```

The first visit to `/admin` creates the owner account. On a public server set `auth.setupToken` so nobody else can do it first. A complete example (pages, store, media, SQLite) is [`apps/site`](https://github.com/sametburaksari/vamos-ui/tree/main/apps/site).

## Admin API

```ts
// app/admin/api/[...path]/route.ts (Next.js app router)
import { createAdminApi } from "@vamos-ui/builder/server";
import { s3Blobs } from "@vamos-ui/builder";
import { siteRegistry } from "@/blocks/registry";
import { store } from "@/lib/store";

const api = createAdminApi({
  store,
  registry: siteRegistry,
  blobs: s3Blobs({ endpoint: process.env.R2_ENDPOINT!, region: "auto", bucket: "media", accessKeyId: process.env.R2_KEY!, secretAccessKey: process.env.R2_SECRET!, publicBase: "https://media.example.com" }),
  mailer: { send: (m) => sendWithYourProvider(m) },
  previewSecret: process.env.PREVIEW_SECRET, // ≥ 32 chars
  auth: { setupToken: process.env.ADMIN_SETUP_TOKEN },
});
export { api as GET, api as POST, api as PUT, api as PATCH, api as DELETE };
```

Routes (under `/admin/api`, JSON, errors as `{ error: { code, message, issues? } }`):

- Session: `GET /session`, `POST /setup`, `POST /login`, `POST /logout`, `POST /logout-all`, `POST /password/forgot`, `POST /password/reset`, `POST /invite/accept`, `POST /me/password`, `PATCH /me`
- Users: `GET /users`, `POST /users/invite`, `PATCH /users/:id`, `DELETE /users/:id`
- Site: `GET /site`, `PATCH /site`, `GET /blocks`, `POST /validate`
- Pages: `GET|POST /pages`, `GET|PATCH|DELETE /pages/:id`, `PUT /pages/:id/draft`, `POST /pages/:id/publish`, `POST /pages/:id/unpublish`, `POST|DELETE /pages/:id/schedule`, `GET /pages/:id/revisions`, `GET /pages/:id/revisions/:rev`, `POST /pages/:id/revisions/:rev/restore`, `POST /pages/:id/preview`
- Library: `GET|POST /library`, `GET|PUT|DELETE /library/:id`, `POST /library/:id/instantiate`
- Menus: `GET|POST /menus`, `GET|PUT|DELETE /menus/:id`
- Redirects: `GET|POST /redirects`, `DELETE /redirects/:id`
- Media: `GET|POST /media` (multipart upload), `GET|PATCH|DELETE /media/:id`
- Audit: `GET /audit`
- Extensions: `{basePath}/{extension id}/…` (e.g. `@vamos-ui/commerce-admin`)

Security: writes need same-origin `Origin`/`Sec-Fetch-Site` and the `x-vamos-csrf: 1` header (the client sends it). Sessions use an HttpOnly, SameSite=Lax cookie (`__Host-` and Secure on https), roll for 14 days, and only a SHA-256 of the token is stored. Passwords are PBKDF2-SHA256 with 310 000 iterations. Failed logins are throttled per IP + email (set `trustProxy` only behind a proxy you control).

## Public site

```ts
import { resolvePage, sitemapXml, robotsTxt } from "@vamos-ui/builder/server";

const r = await resolvePage(store, "/about", "en", { preview: { token: searchParams.get("preview"), secret } });
if (r.kind === "redirect") redirect(r.location);
if (r.kind === "page") return <BlockRenderer doc={r.doc} registry={siteRegistry} locale={r.locale} />;
```

## Building a UI on the core

```ts
import { createHistory, insertNode, updateProps, createNode, createAdminClient } from "@vamos-ui/builder";

const client = createAdminClient("/admin/api");
const page = await client.pages.get(id);
const history = createHistory(page.draft); // subscribe/getSnapshot fit useSyncExternalStore
history.push(insertNode(history.present, createNode(registry, "faq"), { region: "body" }, 2, { registry }));
history.push(updateProps(history.present, nodeId, "title", "Opening hours"), { coalesceKey: `${nodeId}:title` });
await client.pages.saveDraft(id, history.present, { baseVersion: page.version });
```
