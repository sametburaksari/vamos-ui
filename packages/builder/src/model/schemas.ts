// Site model: settings, pages, library sections, menus, redirects, media assets, users.
// zod schemas are the source of truth; types are inferred from them. No Vamos-owned defaults:
// every value comes from the site owner.

import { BlockNodeSchema, ImageRefSchema, LOCALE_KEY_RE, VamosDocSchema, localizedSchema, sanitizeHref, z } from "@vamos-ui/react/blocks/schema";
import type { BlockNode, VamosDoc } from "@vamos-ui/react/blocks/schema";

export const LocaleSchema = z.string().regex(LOCALE_KEY_RE, { message: "Use a locale code like en, tr or en-GB." });
const Localized = (max = 300) => localizedSchema(z.string().max(max));
const IsoDate = z.iso.datetime({ offset: true });
const SafeUrl = z.string().max(2048).refine((h) => sanitizeHref(h) !== null, { message: "Unsupported URL." });
const HttpsUrl = z.url({ protocol: /^https$/ }).max(2048);

// ---------------------------------------------------------------------------------------------
// Theme (the seven axes on <html>; names match packages/ui/src/styles)

export const ACCENT_RE = /^oklch\(\s*[\d.]+%?\s+[\d.]+\s+[\d.]+(deg)?\s*(\/\s*[\d.]+%?\s*)?\)$/;

export const SiteThemeSchema = z.object({
  /** `class="dark"` on <html>; `system` follows the visitor. */
  mode: z.enum(["light", "dark", "system"]).default("system"),
  material: z.enum(["solid", "glass"]).default("solid"),
  /** Built-in accent or a custom `oklch(L C H)` colour. */
  accent: z.union([z.enum(["lime", "ocean", "ember", "rose", "graphite"]), z.string().regex(ACCENT_RE, { message: "Custom accents must be oklch(L C H)." })]).default("graphite"),
  density: z.enum(["compact", "comfortable", "spacious"]).default("comfortable"),
  /** Font preset (`data-font`), e.g. "system", "editorial", "grotesk". */
  font: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/).default("system"),
  /** Corner radius (`data-radius`). */
  radius: z.enum(["none", "sharp", "default", "round", "pill"]).default("default"),
  /** Page backdrop (`data-scene`); `none` = plain. */
  scene: z.enum(["none", "paper", "warm", "ink"]).default("none"),
});
export type SiteTheme = z.output<typeof SiteThemeSchema>;

// ---------------------------------------------------------------------------------------------
// Settings

export const CONSENT_CATEGORIES = ["necessary", "preferences", "analytics", "marketing"] as const;
export type ConsentCategory = (typeof CONSENT_CATEGORIES)[number];

export const SiteSettingsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    tagline: Localized(200).optional(),
    /** Public origin used in sitemaps and links (`https://example.com`). */
    url: z.url({ protocol: /^https?$/ }).max(300).optional(),
    locales: z.array(LocaleSchema).min(1).max(20),
    defaultLocale: LocaleSchema,
    theme: SiteThemeSchema.prefault({}),
    brand: z
      .object({
        logo: ImageRefSchema.optional(),
        logoDark: ImageRefSchema.optional(),
        /** URL of the favicon (PNG/ICO/SVG asset). */
        favicon: SafeUrl.optional(),
        /** Brand accent in oklch; feeds `theme.accent` when set to "custom" by a UI. */
        accentColor: z.string().regex(ACCENT_RE).optional(),
      })
      .prefault({}),
    /** Site-wide header/footer/overlay blocks, used when a page doc has no own `layout`. */
    regions: z
      .object({ header: z.array(BlockNodeSchema), footer: z.array(BlockNodeSchema), overlay: z.array(BlockNodeSchema) })
      .partial()
      .prefault({}),
    seo: z
      .object({
        /** `%s` = page title. */
        titleTemplate: z.string().max(120).optional(),
        description: Localized(320).optional(),
        image: ImageRefSchema.optional(),
        /** Whole site hidden from search engines (staging). */
        noindex: z.boolean().default(false),
      })
      .prefault({}),
    analytics: z
      .object({
        ga4: z.string().regex(/^G-[A-Z0-9]{4,16}$/).optional(),
        gtm: z.string().regex(/^GTM-[A-Z0-9]{4,12}$/).optional(),
        metaPixel: z.string().regex(/^\d{5,20}$/).optional(),
        plausibleDomain: z.string().regex(/^[a-z0-9.-]{3,253}$/).optional(),
      })
      .prefault({}),
    consent: z
      .object({
        enabled: z.boolean().default(true),
        /** Third-party scripts; each runs only after its category is accepted. https `src` only, no inline code. */
        scripts: z
          .array(
            z.object({
              id: z.string().regex(/^[a-z0-9-]{1,40}$/),
              category: z.enum(CONSENT_CATEGORIES),
              src: HttpsUrl,
              placement: z.enum(["head", "body"]).default("body"),
            }),
          )
          .max(30)
          .default([]),
      })
      .prefault({}),
    maintenance: z
      .object({
        enabled: z.boolean().default(false),
        message: Localized(500).optional(),
      })
      .prefault({}),
    updatedAt: IsoDate.optional(),
    updatedBy: z.string().optional(),
  })
  .refine((s) => s.locales.includes(s.defaultLocale), { message: "The default locale must be one of the site locales.", path: ["defaultLocale"] });
export type SiteSettings = z.output<typeof SiteSettingsSchema>;
export type SiteSettingsInput = z.input<typeof SiteSettingsSchema>;

// ---------------------------------------------------------------------------------------------
// Pages

/** `""` = home; otherwise lowercase segments `about`, `services/web-design`. */
export const SLUG_RE = /^(|[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)$/;
export const SlugSchema = z.string().max(200).regex(SLUG_RE, { message: "Slugs are lowercase words separated by hyphens (and / for sub-pages)." });

export const PAGE_STATUSES = ["draft", "published", "scheduled"] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number];

export interface Page {
  id: string;
  /** Per locale; the page is reachable in each locale listed. */
  slugs: Record<string, string>;
  title: string | Record<string, string>;
  parentId: string | null;
  /** Derived: `scheduled` while a scheduled publish waits, else `published` when live, else `draft`. */
  status: PageStatus;
  draft: VamosDoc;
  published: VamosDoc | null;
  /** Snapshot that goes live at `publishAt`. */
  scheduled: VamosDoc | null;
  publishAt: string | null;
  publishedAt: string | null;
  /** True when the draft differs from what is live. */
  dirty: boolean;
  /** Listed in "new page from template". */
  template: boolean;
  createdAt: string;
  createdBy?: string;
  updatedAt: string;
  updatedBy?: string;
}

export const PageCreateSchema = z.object({
  title: localizedSchema(z.string().trim().min(1).max(200)),
  slugs: z.record(LocaleSchema, SlugSchema).refine((r) => Object.keys(r).length > 0, { message: "Give the page at least one slug." }),
  parentId: z.string().nullable().optional(),
  template: z.boolean().optional(),
  /** Start from this doc (template copy). Default: empty. */
  doc: VamosDocSchema.optional(),
  /** Copy the draft of an existing (template) page. */
  fromPageId: z.string().optional(),
});
export type PageCreate = z.input<typeof PageCreateSchema>;

export const PageMetaPatchSchema = z.object({
  title: localizedSchema(z.string().trim().min(1).max(200)).optional(),
  slugs: z.record(LocaleSchema, SlugSchema).optional(),
  parentId: z.string().nullable().optional(),
  template: z.boolean().optional(),
});
export type PageMetaPatch = z.input<typeof PageMetaPatchSchema>;

export type RevisionKind = "publish" | "autosave" | "restore";
export interface PageRevision {
  id: string;
  pageId: string;
  kind: RevisionKind;
  doc: VamosDoc;
  title: Page["title"];
  createdAt: string;
  createdBy?: string;
}

// ---------------------------------------------------------------------------------------------
// Library (reusable sections and page templates)

export const LibraryItemInputSchema = z.object({
  kind: z.enum(["section", "template"]),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).optional(),
  category: z.string().max(60).optional(),
  /** `section`: the saved subtree. `template`: a whole page body. */
  blocks: z.array(BlockNodeSchema).min(1).max(500),
  /** Linked: pages reference it (`global-section` node) and show its latest version. */
  global: z.boolean().default(false),
});
export type LibraryItemInput = z.input<typeof LibraryItemInputSchema>;
export interface LibraryItem extends z.output<typeof LibraryItemInputSchema> {
  id: string;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

// ---------------------------------------------------------------------------------------------
// Menus

export interface MenuItem {
  id: string;
  label: string;
  /** Either an href or a page id (resolved to the page's slug in the menu's locale). */
  href?: string;
  pageId?: string;
  newTab?: boolean;
  children?: MenuItem[];
}

const MenuItemSchema: z.ZodType<MenuItem> = z.lazy(() =>
  z
    .object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
      label: z.string().trim().min(1).max(80),
      href: SafeUrl.optional(),
      pageId: z.string().max(80).optional(),
      newTab: z.boolean().optional(),
      children: z.array(MenuItemSchema).max(50).optional(),
    })
    .refine((i) => !!i.href !== !!i.pageId, { message: "A menu item links to either a URL or a page." }),
);

const depthOf = (items: MenuItem[] | undefined): number => (items?.length ? 1 + Math.max(...items.map((i) => depthOf(i.children))) : 0);

export const MenuInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Where the theme shows it ("header", "footer", "legal"…). */
  location: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
  /** Items per locale. */
  items: z.record(LocaleSchema, z.array(MenuItemSchema).max(100)).refine((r) => Object.values(r).every((list) => depthOf(list) <= 3), { message: "Menus nest at most three levels deep." }),
});
export type MenuInput = z.input<typeof MenuInputSchema>;
export interface Menu extends z.output<typeof MenuInputSchema> {
  id: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------------------------
// Redirects

export const PathSchema = z
  .string()
  .max(1000)
  .regex(/^\/[^\s?#]*$/, { message: "Paths start with / and have no query or fragment." });

export const RedirectInputSchema = z
  .object({
    from: PathSchema,
    /** A site path or an absolute http(s) URL. */
    to: z.string().max(2048).refine((t) => t.startsWith("/") || /^https?:\/\//i.test(t), { message: "Redirect to a /path or an http(s) URL." }),
    status: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
    note: z.string().max(200).optional(),
  })
  .refine((r) => normalizePath(r.from) !== normalizePath(r.to), { message: "A redirect cannot point to itself.", path: ["to"] });
export type RedirectInput = z.input<typeof RedirectInputSchema>;
export interface Redirect extends z.output<typeof RedirectInputSchema> {
  id: string;
  createdAt: string;
  createdBy?: string;
}

/** `/About/` → `/about`; keeps `/`. Used for redirect keys and page lookups. */
export function normalizePath(path: string): string {
  let p = path.split(/[?#]/)[0] ?? "/";
  try {
    p = decodeURI(p);
  } catch {
    /* keep raw */
  }
  p = "/" + p.replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");
  return p.toLowerCase();
}

// ---------------------------------------------------------------------------------------------
// Media

export interface MediaAsset {
  id: string;
  /** Key in the BlobStore. */
  blobKey: string;
  url: string;
  filename: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  alt?: string | Record<string, string>;
  /** SHA-256 hex of the bytes (dedupe, cache busting). */
  sha256: string;
  createdAt: string;
  createdBy?: string;
}

export const MediaPatchSchema = z.object({
  alt: localizedSchema(z.string().max(300)).optional(),
  filename: z.string().trim().min(1).max(200).optional(),
});

// ---------------------------------------------------------------------------------------------
// Audit

export interface AuditEntry {
  id: string;
  at: string;
  action: string;
  actor?: { id: string; email: string };
  target?: { type: string; id: string };
  ip?: string;
  meta?: Record<string, unknown>;
}

export type { BlockNode, VamosDoc };
