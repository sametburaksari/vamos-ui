# @vamos-ui/builder

## 0.2.0 — 2027-01-01

### Minor Changes

- 1424cd8: `BlockNode.label`: an optional, editor-only block name (max 80 characters). Backward compatible: older docs need no change and renderers ignore it; the block editor's ProseMirror conversion keeps it. In `@vamos-ui/builder`, the new `setLabel` doc op backs the navigator's Rename, which now works for every block (it no longer writes a layout box's accessible-name `label` prop).
- 1424cd8: `@vamos-ui/builder/react`: the admin app (`<AdminApp>`) with first-run setup, sign in, password reset and invites, dashboard, pages, site settings with all seven theme axes, menus, media library, users and roles, redirects, sections library, activity log and account screens, extension screens for other packages, en + tr strings, and `nextAdmin` mounting snippets for Next.js.
- 1424cd8: New package `@vamos-ui/builder` (FSL-1.1-ALv2): the page builder core that runs inside each site. Pure doc operations on `VamosDoc` (insert, move, duplicate, wrap/unwrap, props by path, slot/region rules) with an undo history; site model and zod schemas; pages with drafts, publish/schedule, revisions and restore; settings, sections library with linked global sections, menus, redirects and an audit log — all over `DataStore`. Media through a `BlobStore` (memory, filesystem, S3/R2 with SigV4), upload validation, SVG sanitizing and image dimension sniffing. Auth with PBKDF2 passwords, hashed session tokens, throttling, CSRF checks, reset/invite links and roles. `createAdminApi()` is one `Request → Response` handler for `/admin/api/*` with extensions; `./server` adds `resolvePage`, draft-preview tokens, `sitemapXml`, `robotsTxt` and `llmsTxt`. A typed `createAdminClient()` drives it from a UI.
- 1424cd8: Page editor: paragraph, heading, list, list item and quote blocks are edited in the inspector with the kit's rich-text editor, so bold, italic, links and the other marks are kept (no more "formatting will be lost" note). Lists keep their item ids and nesting; quotes keep their paragraphs and citation.
- 1424cd8: Maintenance mode at the HTTP level: `maintenanceGate()` decides whether a request gets the maintenance page (admin paths, signed-in editors, valid preview links and exempt paths pass), and `maintenanceResponse()` / `maintenanceHeaders()` answer `503 Service Unavailable` with `Retry-After` and `Cache-Control: no-store`. `resolvePage` maintenance results now carry `retryAfter` (option `retryAfter`, default one hour).
- 1424cd8: The packages ship compiled JavaScript and type declarations. Their stylesheets carry the Tailwind v4 `@source` lines, so importing `@vamos-ui/builder/react/styles.css` and the new `@vamos-ui/commerce-admin/react/styles.css` is all the setup the admin screens need.

### Patch Changes

- 1424cd8: Admin sidebar: nav items can carry a localized `groupLabel`, so the store group reads "Store" / "Mağaza" instead of the raw id; the store's nav items (overview, orders, products, stock, returns, discount codes, shipping, store settings, marketplaces, invoices) each get their own icon.
- 1424cd8: Page editor: the "Add section" zone now sits at the end of the page body, above the site footer, instead of below it.
- 1424cd8: Page editor: the inspector's empty state shows one title ("Nothing selected") instead of two.
- 1424cd8: Page editor below 1180 px: the top bar no longer overlaps (the title column gives way), and the icon-only panel tabs show their icons and keep their names for screen readers.
- 1424cd8: `SchemaForm`: a `widgets.image` widget now edits every `f.image()` field, including images nested in groups and lists (gallery items, team members, testimonials); without one, images are still edited as a group. The page editor's media picker uses it, so nested images get the picker like top-level ones.
- 1424cd8: New `siteLabelsFor(locale)`: every built-in string of the site blocks in one language, picked per block type. `renderDoc` and `BlockRenderer` accept it as `labels`. The page editor's canvas now uses it, so a page edited in Turkish, German, French, Spanish or Arabic shows the same built-in strings as the published page.
  
  The admin's setup and sign-in screens open in the browser's language (English or Turkish). The editor's panel tabs show their full names instead of overflowing the panel.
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
  - @vamos-ui/react@0.11.0
