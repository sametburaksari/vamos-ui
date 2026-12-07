---
"@vamos-ui/builder": minor
---

New package `@vamos-ui/builder` (FSL-1.1-ALv2): the page builder core that runs inside each site. Pure doc operations on `VamosDoc` (insert, move, duplicate, wrap/unwrap, props by path, slot/region rules) with an undo history; site model and zod schemas; pages with drafts, publish/schedule, revisions and restore; settings, sections library with linked global sections, menus, redirects and an audit log — all over `DataStore`. Media through a `BlobStore` (memory, filesystem, S3/R2 with SigV4), upload validation, SVG sanitizing and image dimension sniffing. Auth with PBKDF2 passwords, hashed session tokens, throttling, CSRF checks, reset/invite links and roles. `createAdminApi()` is one `Request → Response` handler for `/admin/api/*` with extensions; `./server` adds `resolvePage`, draft-preview tokens, `sitemapXml`, `robotsTxt` and `llmsTxt`. A typed `createAdminClient()` drives it from a UI.
