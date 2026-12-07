// The admin API: one `(req: Request) => Promise<Response>` handler mounted at `/admin/api/*`
// (Next.js route handler, Cloudflare Worker, Node, Bun). JSON in/out, zod-validated, permission
// checks per route, CSRF checks on every write, and extensions (commerce-admin) that add routes,
// navigation items and permissions.
//
//   // app/admin/api/[...path]/route.ts
//   const api = createAdminApi({ store, blobs, registry, mailer, previewSecret: process.env.PREVIEW_SECRET });
//   export const GET = api, POST = api, PUT = api, PATCH = api, DELETE = api;

import { z, type BlockRegistry } from "@vamos-ui/react/blocks/schema";
import type { DataStore } from "@vamos-ui/react/data";
import { BuilderError } from "../errors";
import { en, tr } from "../i18n";
import { validateDoc } from "../doc/ops";
import { pagesRepo } from "../repo/pages";
import { auditLog, libraryRepo, menusRepo, redirectsRepo, settingsRepo } from "../repo/site";
import { systemClock, type Clock } from "../repo/collections";
import { LibraryItemInputSchema, LocaleSchema, MenuInputSchema, PageCreateSchema, PageMetaPatchSchema, RedirectInputSchema, type AuditEntry } from "../model/schemas";
import { mediaRepo } from "../media/media";
import type { BlobStore } from "../media/blobs";
import type { UploadPolicy } from "../media/upload";
import { createAuth, type AuthOptions, type Mailer, type PublicUser } from "../auth/auth";
import { can as canRole, DEFAULT_PERMISSIONS, extendPermissions, permissionsOf, assignableRoles, ROLES, type Permission, type PermissionMap, type Role } from "../auth/roles";
import { checkCsrf, clientIp, parseCookies, serializeCookie, sessionCookieName, CSRF_HEADER } from "../auth/http";
import { createPreviewToken } from "../public/preview";
import { compilePath, errorResponse, json, matchPath, readJson, type CompiledPath } from "./http";

// ---------------------------------------------------------------------------------------------
// Types

export type RouteAccess = Permission | "public" | "authenticated";
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface AdminServices {
  store: DataStore;
  blobs?: BlobStore;
  registry?: BlockRegistry;
  auth: ReturnType<typeof createAuth>;
  pages: ReturnType<typeof pagesRepo>;
  settings: ReturnType<typeof settingsRepo>;
  library: ReturnType<typeof libraryRepo>;
  menus: ReturnType<typeof menusRepo>;
  redirects: ReturnType<typeof redirectsRepo>;
  media?: ReturnType<typeof mediaRepo>;
  audit: ReturnType<typeof auditLog>;
}

export interface AdminContext {
  req: Request;
  url: URL;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Signed-in user (null on public routes when nobody is signed in). */
  user: PublicUser | null;
  ip: string;
  can(permission: Permission): boolean;
  /** Throws `forbidden` unless the user has the permission. */
  require(permission: Permission): void;
  /** JSON body, validated when a schema is given. */
  body<T = unknown>(schema?: z.ZodType<T>): Promise<T>;
  audit(action: string, target?: AuditEntry["target"], meta?: Record<string, unknown>): Promise<void>;
  services: AdminServices;
  /** Sets a response header (cookies…) on the final response. */
  setHeader(name: string, value: string): void;
}

/** A handler returns a Response, or data that is sent as JSON (undefined → 204). */
export type AdminHandler = (ctx: AdminContext) => Promise<unknown> | unknown;

export interface AdminRoute {
  method: HttpMethod;
  /** Relative to the API base (core) or to `/{extension id}` (extensions): `/orders/:id`. */
  path: string;
  access: RouteAccess;
  handler: AdminHandler;
}

export interface AdminNavItem {
  id: string;
  label: string | Record<string, string>;
  /** Admin UI path (`/admin/orders`). */
  href: string;
  icon?: string;
  /** Shown only with this permission. */
  permission?: Permission;
  /** Sort order (core items use 10, 20, …). */
  order?: number;
  /** Items sharing a group id are listed together under one sidebar heading. */
  group?: string;
  /** Localized heading for `group` (first item that sets it wins). Falls back to the group id, title-cased. */
  groupLabel?: string | Record<string, string>;
}

export interface AdminExtension {
  /** Kebab-case; routes mount at `{basePath}/{id}/…`. */
  id: string;
  routes?: AdminRoute[];
  nav?: AdminNavItem[];
  /** New permissions and the roles that get them by default. */
  permissions?: { id: Permission; label?: string | Record<string, string>; roles?: Role[] }[];
}

export interface AdminApiOptions {
  store: DataStore;
  blobs?: BlobStore;
  registry?: BlockRegistry;
  mailer?: Mailer;
  /** Default `/admin/api`. */
  basePath?: string;
  /** Admin UI path for email links. Default `/admin`. */
  adminPath?: string;
  auth?: Omit<AuthOptions, "store" | "mailer" | "now">;
  /** Replaces the default role → permission map. */
  permissions?: PermissionMap;
  extensions?: AdminExtension[];
  /** ≥ 32 chars; enables draft-preview links. */
  previewSecret?: string;
  /** Extra origins allowed to call the API (a separate admin host). */
  allowedOrigins?: string[];
  /** Read the client IP from proxy headers (only behind a proxy you control). */
  trustProxy?: boolean;
  uploadPolicy?: UploadPolicy;
  /** Max JSON body. Default 2.5 MB. */
  maxJsonBytes?: number;
  /** Secure (`__Host-`) cookies: "auto" = when the request is https. */
  secureCookies?: boolean | "auto";
  /** Public site origin for links in emails. Default: the request origin. */
  publicOrigin?: string;
  now?: Clock;
  /** Unexpected errors (500s) go here. */
  onError?: (error: unknown) => void;
}

export type AdminApi = ((req: Request) => Promise<Response>) & {
  services: AdminServices;
  routes: { method: HttpMethod; path: string; access: RouteAccess }[];
  permissions: PermissionMap;
};

const RESERVED = new Set(["session", "setup", "login", "logout", "logout-all", "password", "invite", "me", "users", "site", "pages", "library", "menus", "redirects", "media", "audit", "blocks", "validate"]);

// ---------------------------------------------------------------------------------------------
// Request schemas

const SetupSchema = z.object({
  email: z.string(),
  name: z.string(),
  password: z.string(),
  siteName: z.string().trim().min(1).max(120),
  locale: LocaleSchema.default("en"),
  locales: z.array(LocaleSchema).min(1).max(20).optional(),
  setupToken: z.string().optional(),
});
const LoginSchema = z.object({ email: z.string().max(254), password: z.string().max(256) });
const EmailOnly = z.object({ email: z.string().max(254) });
const ResetSchema = z.object({ token: z.string().max(200), password: z.string().max(256) });
const AcceptSchema = z.object({ token: z.string().max(200), password: z.string().max(256), name: z.string().max(120).optional() });
const ChangePasswordSchema = z.object({ current: z.string().max(256), password: z.string().max(256) });
const MePatchSchema = z.object({ name: z.string().max(120).optional(), locale: LocaleSchema.optional() });
const InviteSchema = z.object({ email: z.string(), name: z.string(), role: z.enum(ROLES), locale: LocaleSchema.optional() });
const UserPatchSchema = z.object({ name: z.string().optional(), role: z.enum(ROLES).optional(), status: z.enum(["active", "disabled"]).optional(), locale: LocaleSchema.optional() });
const DraftSchema = z.object({ doc: z.unknown(), baseVersion: z.number().int().nonnegative().optional(), autosave: z.boolean().optional() });
const VersionSchema = z.object({ baseVersion: z.number().int().nonnegative().optional() }).default({});
const ScheduleSchema = z.object({ publishAt: z.iso.datetime({ offset: true }) });
const InstantiateSchema = z.object({ mode: z.enum(["copy", "linked"]).default("copy") });
const ValidateSchema = z.object({ doc: z.unknown() });

// ---------------------------------------------------------------------------------------------

export function createAdminApi(opts: AdminApiOptions): AdminApi {
  const now = opts.now ?? systemClock;
  const base = (opts.basePath ?? "/admin/api").replace(/\/+$/, "");
  const adminPath = (opts.adminPath ?? "/admin").replace(/\/+$/, "");
  if (opts.previewSecret !== undefined && opts.previewSecret.length < 32) throw new TypeError("createAdminApi: previewSecret must be at least 32 characters");

  const auth = createAuth({ ...opts.auth, store: opts.store, now, ...(opts.mailer ? { mailer: opts.mailer } : {}) });
  const services: AdminServices = {
    store: opts.store,
    ...(opts.blobs ? { blobs: opts.blobs } : {}),
    ...(opts.registry ? { registry: opts.registry } : {}),
    auth,
    pages: pagesRepo(opts.store, { now, ...(opts.registry ? { registry: opts.registry } : {}) }),
    settings: settingsRepo(opts.store, { now }),
    library: libraryRepo(opts.store, { now }),
    menus: menusRepo(opts.store, { now }),
    redirects: redirectsRepo(opts.store, { now }),
    ...(opts.blobs ? { media: mediaRepo(opts.store, opts.blobs, { now, ...(opts.uploadPolicy ? { policy: opts.uploadPolicy } : {}) }) } : {}),
    audit: auditLog(opts.store, { now }),
  };

  // Extensions: validate ids, merge permissions.
  const extensions = opts.extensions ?? [];
  const seen = new Set<string>();
  for (const ext of extensions) {
    if (!/^[a-z][a-z0-9-]{1,39}$/.test(ext.id) || RESERVED.has(ext.id) || seen.has(ext.id)) throw new TypeError(`createAdminApi: invalid or duplicate extension id "${ext.id}"`);
    seen.add(ext.id);
  }
  const grants = extensions.flatMap((e) => (e.permissions ?? []).map((p) => Object.fromEntries((p.roles ?? []).map((r) => [r, [p.id]])) as Partial<Record<Role, Permission[]>>));
  const permissions = extendPermissions(opts.permissions ?? DEFAULT_PERMISSIONS, grants);
  const can = (user: PublicUser | null, p: Permission) => !!user && canRole(user.role, p, permissions);

  const siteName = async () => (await services.settings.get())?.name ?? "";
  const origin = (url: URL) => (opts.publicOrigin ?? url.origin).replace(/\/+$/, "");
  const isSecure = (url: URL) => (opts.secureCookies === "auto" || opts.secureCookies === undefined ? url.protocol === "https:" : opts.secureCookies);
  const ttlSeconds = Math.floor((opts.auth?.sessionTtlMs ?? 14 * 24 * 3600_000) / 1000);
  const sessionCookie = (url: URL, token: string) => serializeCookie(sessionCookieName(isSecure(url)), token, { secure: isSecure(url), maxAge: ttlSeconds });
  const clearCookie = (url: URL) => serializeCookie(sessionCookieName(isSecure(url)), "", { secure: isSecure(url), maxAge: 0 });
  const need = <T>(v: T | undefined, what: string): T => {
    if (!v) throw new BuilderError("not_found", `${what} is not configured on this site.`);
    return v;
  };
  const found = <T>(v: T | null | undefined, what: string): T => {
    if (v === null || v === undefined) throw new BuilderError("not_found", `${what} not found.`);
    return v;
  };

  // ---- navigation --------------------------------------------------------------------------
  const coreNav: AdminNavItem[] = (
    [
      ["dashboard", "", undefined, 10],
      ["pages", "/pages", "pages.read", 20],
      ["library", "/library", "pages.read", 30],
      ["menus", "/menus", "menus.write", 40],
      ["media", "/media", "media.read", 50],
      ["redirects", "/redirects", "redirects.write", 60],
      ["users", "/users", "users.read", 80],
      ["settings", "/settings", "site.write", 90],
      ["audit", "/activity", "audit.read", 95],
    ] as const
  ).map(([id, href, permission, order]) => ({ id, label: { en: en.nav[id], tr: tr.nav[id] }, href: `${adminPath}${href}`, order, ...(permission ? { permission } : {}) }));
  const allNav = [...coreNav, ...extensions.flatMap((e) => (e.nav ?? []).map((n) => ({ ...n, id: `${e.id}.${n.id}` })))].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

  // ---- routes ------------------------------------------------------------------------------
  const r = (method: HttpMethod, path: string, access: RouteAccess, handler: AdminHandler): AdminRoute => ({ method, path, access, handler });

  const core: AdminRoute[] = [
    // Session & account
    r("GET", "/session", "public", async (c) => ({
      setupRequired: await auth.setupRequired(),
      user: c.user,
      permissions: c.user ? permissionsOf(c.user.role, permissions) : [],
      assignableRoles: c.user ? assignableRoles(c.user.role) : [],
      nav: c.user ? allNav.filter((n) => !n.permission || c.can(n.permission)) : [],
      csrfHeader: CSRF_HEADER,
      features: { media: !!opts.blobs, preview: !!opts.previewSecret, mail: !!opts.mailer },
    })),
    r("POST", "/setup", "public", async (c) => {
      const body = await c.body(SetupSchema);
      const meta = { ip: c.ip, userAgent: c.req.headers.get("user-agent") ?? undefined };
      const { user, token } = await auth.setup({ email: body.email, name: body.name, password: body.password, locale: body.locale, ...(body.setupToken ? { setupToken: body.setupToken } : {}) }, meta);
      if (!(await services.settings.get())) {
        const locales = body.locales?.includes(body.locale) ? body.locales : [body.locale, ...(body.locales ?? [])];
        await services.settings.save({ name: body.siteName, locales: [...new Set(locales)], defaultLocale: body.locale }, { actor: user.id });
      }
      c.setHeader("set-cookie", sessionCookie(c.url, token));
      await services.audit.record({ action: "user.setup", actor: { id: user.id, email: user.email }, ip: c.ip });
      return { user };
    }),
    r("POST", "/login", "public", async (c) => {
      const body = await c.body(LoginSchema);
      try {
        const { user, token } = await auth.login(body, { ip: c.ip, userAgent: c.req.headers.get("user-agent") ?? undefined });
        c.setHeader("set-cookie", sessionCookie(c.url, token));
        await services.audit.record({ action: "user.login", actor: { id: user.id, email: user.email }, ip: c.ip });
        return { user };
      } catch (e) {
        if (e instanceof BuilderError && (e.code === "unauthorized" || e.code === "rate_limited")) await services.audit.record({ action: e.code === "rate_limited" ? "user.login_locked" : "user.login_failed", ip: c.ip, meta: { email: body.email.slice(0, 254).toLowerCase() } });
        throw e;
      }
    }),
    r("POST", "/logout", "public", async (c) => {
      await auth.logout(parseCookies(c.req.headers.get("cookie"))[sessionCookieName(isSecure(c.url))]);
      c.setHeader("set-cookie", clearCookie(c.url));
      if (c.user) await c.audit("user.logout");
    }),
    r("POST", "/logout-all", "authenticated", async (c) => {
      await auth.logoutAll(c.user!.id);
      c.setHeader("set-cookie", clearCookie(c.url));
      await c.audit("user.logout_all");
    }),
    r("POST", "/password/forgot", "public", async (c) => {
      const { email } = await c.body(EmailOnly);
      await auth.requestPasswordReset(email, (t) => `${origin(c.url)}${adminPath}/reset?token=${t}`, { site: await siteName() });
      return { ok: true };
    }),
    r("POST", "/password/reset", "public", async (c) => {
      const body = await c.body(ResetSchema);
      const user = await auth.resetPassword(body.token, body.password);
      await services.audit.record({ action: "user.password_reset", actor: { id: user.id, email: user.email }, ip: c.ip });
      return { ok: true };
    }),
    r("POST", "/invite/accept", "public", async (c) => {
      const body = await c.body(AcceptSchema);
      const { user, token } = await auth.acceptInvite(body.token, { password: body.password, ...(body.name ? { name: body.name } : {}) }, { ip: c.ip, userAgent: c.req.headers.get("user-agent") ?? undefined });
      c.setHeader("set-cookie", sessionCookie(c.url, token));
      await services.audit.record({ action: "user.invite_accepted", actor: { id: user.id, email: user.email }, ip: c.ip });
      return { user };
    }),
    r("POST", "/me/password", "authenticated", async (c) => {
      const body = await c.body(ChangePasswordSchema);
      const { token } = await auth.changePassword(c.user!.id, body.current, body.password, { ip: c.ip }, { site: await siteName() });
      c.setHeader("set-cookie", sessionCookie(c.url, token));
      await c.audit("user.password_change");
      return { ok: true };
    }),
    r("PATCH", "/me", "authenticated", async (c) => auth.updateUser(c.user!, c.user!.id, await c.body(MePatchSchema))),

    // Users
    r("GET", "/users", "users.read", async () => auth.listUsers()),
    r("POST", "/users/invite", "users.write", async (c) => {
      const body = await c.body(InviteSchema);
      const user = await auth.invite(body, c.user!, (t) => `${origin(c.url)}${adminPath}/invite?token=${t}`, { site: await siteName() });
      await c.audit("user.invite", { type: "user", id: user.id }, { role: user.role });
      return user;
    }),
    r("PATCH", "/users/:id", "users.write", async (c) => {
      const user = await auth.updateUser(c.user!, c.params.id!, await c.body(UserPatchSchema));
      await c.audit("user.update", { type: "user", id: user.id });
      return user;
    }),
    r("DELETE", "/users/:id", "users.write", async (c) => {
      await auth.removeUser(c.user!, c.params.id!);
      await c.audit("user.delete", { type: "user", id: c.params.id! });
    }),

    // Site settings
    r("GET", "/site", "site.read", async () => found(await services.settings.get(), "Site settings")),
    r("PATCH", "/site", "site.write", async (c) => {
      const body = await c.body(z.record(z.string(), z.unknown()));
      const { baseVersion, ...patch } = body as { baseVersion?: number } & Record<string, unknown>;
      const saved = await services.settings.patch(patch, { actor: c.user!.id, ...(typeof baseVersion === "number" ? { baseVersion } : {}) });
      await c.audit("site.update", undefined, { keys: Object.keys(patch) });
      return saved;
    }),

    // Blocks (for the inserter / inspector)
    r("GET", "/blocks", "pages.read", async () =>
      (opts.registry?.definitions ?? []).map((d) => ({ type: d.type, title: d.title, description: d.description, category: d.category, region: d.region, icon: d.icon, keywords: d.keywords, variants: d.variants, defaultVariant: d.defaultVariant, slots: d.slots, supports: d.supports, version: d.version })),
    ),
    r("POST", "/validate", "pages.read", async (c) => validateDoc((await c.body(ValidateSchema)).doc, opts.registry)),

    // Pages
    r("GET", "/pages", "pages.read", async (c) => {
      const q = c.query;
      const status = q.get("status");
      return services.pages.list({
        ...(status === "draft" || status === "published" || status === "scheduled" ? { status } : {}),
        ...(q.has("template") ? { template: q.get("template") === "true" } : {}),
        ...(q.get("q") ? { q: q.get("q")! } : {}),
      });
    }),
    r("POST", "/pages", "pages.write", async (c) => {
      const page = await services.pages.create(await c.body(PageCreateSchema), c.user!.id);
      await c.audit("page.create", { type: "page", id: page.id });
      return json(page, { status: 201 });
    }),
    r("GET", "/pages/:id", "pages.read", async (c) => found(await services.pages.get(c.params.id!), "Page")),
    r("PATCH", "/pages/:id", "pages.write", async (c) => {
      const body = await c.body(PageMetaPatchSchema.extend({ baseVersion: z.number().int().optional() }));
      const { baseVersion, ...patch } = body;
      const page = await services.pages.updateMeta(c.params.id!, patch, { actor: c.user!.id, ...(baseVersion !== undefined ? { baseVersion } : {}) });
      await c.audit("page.update", { type: "page", id: page.id }, { keys: Object.keys(patch) });
      return page;
    }),
    r("DELETE", "/pages/:id", "pages.delete", async (c) => {
      await services.pages.remove(c.params.id!);
      await c.audit("page.delete", { type: "page", id: c.params.id! });
    }),
    r("PUT", "/pages/:id/draft", "pages.write", async (c) => {
      const body = await c.body(DraftSchema);
      return services.pages.saveDraft(c.params.id!, body.doc as never, { actor: c.user!.id, ...(body.baseVersion !== undefined ? { baseVersion: body.baseVersion } : {}), ...(body.autosave !== undefined ? { autosave: body.autosave } : {}) });
    }),
    r("POST", "/pages/:id/publish", "pages.publish", async (c) => {
      const { baseVersion } = await c.body(VersionSchema);
      const page = await services.pages.publish(c.params.id!, { actor: c.user!.id, ...(baseVersion !== undefined ? { baseVersion } : {}) });
      await c.audit("page.publish", { type: "page", id: page.id });
      return page;
    }),
    r("POST", "/pages/:id/unpublish", "pages.publish", async (c) => {
      const page = await services.pages.unpublish(c.params.id!, { actor: c.user!.id });
      await c.audit("page.unpublish", { type: "page", id: page.id });
      return page;
    }),
    r("POST", "/pages/:id/schedule", "pages.publish", async (c) => {
      const { publishAt } = await c.body(ScheduleSchema);
      const page = await services.pages.schedule(c.params.id!, publishAt, { actor: c.user!.id });
      await c.audit("page.schedule", { type: "page", id: page.id }, { publishAt });
      return page;
    }),
    r("DELETE", "/pages/:id/schedule", "pages.publish", async (c) => {
      const page = await services.pages.cancelSchedule(c.params.id!, { actor: c.user!.id });
      await c.audit("page.unschedule", { type: "page", id: page.id });
      return page;
    }),
    r("GET", "/pages/:id/revisions", "pages.read", async (c) => services.pages.revisions(c.params.id!)),
    r("GET", "/pages/:id/revisions/:rev", "pages.read", async (c) => found(await services.pages.getRevision(c.params.id!, c.params.rev!), "Revision")),
    r("POST", "/pages/:id/revisions/:rev/restore", "pages.write", async (c) => {
      const page = await services.pages.restore(c.params.id!, c.params.rev!, { actor: c.user!.id });
      await c.audit("page.restore", { type: "page", id: page.id }, { revision: c.params.rev });
      return page;
    }),
    r("POST", "/pages/:id/preview", "pages.read", async (c) => {
      const secret = need(opts.previewSecret, "Draft preview");
      found(await services.pages.get(c.params.id!), "Page");
      const ttlSeconds = 3600;
      return { token: await createPreviewToken(secret, c.params.id!, { ttlSeconds, now: now() }), expiresAt: new Date(now().getTime() + ttlSeconds * 1000).toISOString() };
    }),

    // Library
    r("GET", "/library", "pages.read", async (c) => {
      const kind = c.query.get("kind");
      return services.library.list({ ...(kind === "section" || kind === "template" ? { kind } : {}), ...(c.query.has("global") ? { global: c.query.get("global") === "true" } : {}) });
    }),
    r("POST", "/library", "library.write", async (c) => {
      const item = await services.library.create(await c.body(LibraryItemInputSchema), c.user!.id);
      await c.audit("library.create", { type: "library", id: item.id });
      return json(item, { status: 201 });
    }),
    r("GET", "/library/:id", "pages.read", async (c) => found(await services.library.get(c.params.id!), "Library item")),
    r("PUT", "/library/:id", "library.write", async (c) => {
      const item = await services.library.update(c.params.id!, await c.body(LibraryItemInputSchema.partial()), c.user!.id);
      await c.audit("library.update", { type: "library", id: item.id });
      return item;
    }),
    r("DELETE", "/library/:id", "library.write", async (c) => {
      found((await services.library.remove(c.params.id!)) || null, "Library item");
      await c.audit("library.delete", { type: "library", id: c.params.id! });
    }),
    r("POST", "/library/:id/instantiate", "pages.write", async (c) => ({ nodes: await services.library.instantiate(c.params.id!, (await c.body(InstantiateSchema)).mode) })),

    // Menus
    r("GET", "/menus", "site.read", async () => services.menus.list()),
    r("POST", "/menus", "menus.write", async (c) => {
      const menu = await services.menus.create(await c.body(MenuInputSchema));
      await c.audit("menu.create", { type: "menu", id: menu.id });
      return json(menu, { status: 201 });
    }),
    r("GET", "/menus/:id", "site.read", async (c) => found(await services.menus.get(c.params.id!), "Menu")),
    r("PUT", "/menus/:id", "menus.write", async (c) => {
      const menu = await services.menus.update(c.params.id!, await c.body(MenuInputSchema));
      await c.audit("menu.update", { type: "menu", id: menu.id });
      return menu;
    }),
    r("DELETE", "/menus/:id", "menus.write", async (c) => {
      found((await services.menus.remove(c.params.id!)) || null, "Menu");
      await c.audit("menu.delete", { type: "menu", id: c.params.id! });
    }),

    // Redirects
    r("GET", "/redirects", "site.read", async () => services.redirects.list()),
    r("POST", "/redirects", "redirects.write", async (c) => {
      const red = await services.redirects.upsert(await c.body(RedirectInputSchema), c.user!.id);
      await c.audit("redirect.save", { type: "redirect", id: red.id }, { from: red.from, to: red.to });
      return json(red, { status: 201 });
    }),
    r("DELETE", "/redirects/:id", "redirects.write", async (c) => {
      found((await services.redirects.remove(c.params.id!)) || null, "Redirect");
      await c.audit("redirect.delete", { type: "redirect", id: c.params.id! });
    }),

    // Media
    r("GET", "/media", "media.read", async (c) => {
      const media = need(services.media, "Media storage");
      const limit = Number(c.query.get("limit") ?? "60");
      return media.list({ ...(c.query.get("q") ? { q: c.query.get("q")! } : {}), ...(c.query.get("type") ? { type: c.query.get("type")! } : {}), ...(c.query.get("cursor") ? { cursor: c.query.get("cursor")! } : {}), limit: Number.isFinite(limit) ? Math.min(200, Math.max(1, limit)) : 60 });
    }),
    r("POST", "/media", "media.write", async (c) => {
      const media = need(services.media, "Media storage");
      const type = c.req.headers.get("content-type") ?? "";
      if (!/^multipart\/form-data\b/i.test(type)) throw new BuilderError("unsupported_media_type", "Upload files as multipart/form-data.");
      const max = (opts.uploadPolicy?.maxBytes ?? 10 * 1024 * 1024) + 64 * 1024;
      if (Number(c.req.headers.get("content-length") ?? "0") > max) throw new BuilderError("payload_too_large", "The file is too large.");
      let form: FormData;
      try {
        form = await c.req.formData();
      } catch {
        throw new BuilderError("bad_request", "The upload could not be read.");
      }
      const file = form.get("file");
      if (!file || typeof file === "string") throw new BuilderError("validation_failed", "Choose a file to upload.", [{ path: "file", message: "Required." }]);
      const alt = form.get("alt");
      const asset = await media.upload({ bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name || "file", ...(typeof alt === "string" && alt.trim() ? { alt: alt.trim().slice(0, 300) } : {}) }, c.user!.id);
      await c.audit("media.upload", { type: "media", id: asset.id }, { mime: asset.mime, size: asset.size });
      return json(asset, { status: 201 });
    }),
    r("GET", "/media/:id", "media.read", async (c) => found(await need(services.media, "Media storage").get(c.params.id!), "File")),
    r("PATCH", "/media/:id", "media.write", async (c) => need(services.media, "Media storage").update(c.params.id!, await c.body(z.object({ alt: z.unknown().optional(), filename: z.string().optional() })) as never)),
    r("DELETE", "/media/:id", "media.delete", async (c) => {
      found((await need(services.media, "Media storage").remove(c.params.id!)) || null, "File");
      await c.audit("media.delete", { type: "media", id: c.params.id! });
    }),

    // Audit
    r("GET", "/audit", "audit.read", async (c) => {
      const limit = Number(c.query.get("limit") ?? "50");
      return services.audit.list({ limit: Number.isFinite(limit) ? Math.min(200, Math.max(1, limit)) : 50, ...(c.query.get("cursor") ? { cursor: c.query.get("cursor")! } : {}), ...(c.query.get("action") ? { action: c.query.get("action")! } : {}) });
    }),
  ];

  const table: (AdminRoute & { compiled: CompiledPath })[] = [
    ...core.map((rt) => ({ ...rt, compiled: compilePath(rt.path) })),
    ...extensions.flatMap((e) => (e.routes ?? []).map((rt) => ({ ...rt, path: `/${e.id}${rt.path}`, compiled: compilePath(`/${e.id}${rt.path}`) }))),
  ];

  const handler = async (req: Request): Promise<Response> => {
    const extraHeaders: [string, string][] = [];
    try {
      const url = new URL(req.url);
      if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) throw new BuilderError("not_found", "Not found.");
      const path = url.pathname.slice(base.length) || "/";
      const method = req.method.toUpperCase();
      let params: Record<string, string> | null = null;
      let route: (typeof table)[number] | undefined;
      let pathMatched = false;
      for (const rt of table) {
        const m = matchPath(rt.compiled, path);
        if (!m) continue;
        pathMatched = true;
        if (rt.method === method || (method === "HEAD" && rt.method === "GET")) {
          route = rt;
          params = m;
          break;
        }
      }
      if (!route) throw pathMatched ? new BuilderError("method_not_allowed", "This action is not supported here.") : new BuilderError("not_found", "Not found.");

      const csrf = checkCsrf(req, opts.allowedOrigins);
      if (!csrf.ok) throw new BuilderError("csrf", "The request was blocked for security reasons. Reload the page and try again.");

      const ip = clientIp(req, !!opts.trustProxy);
      const cookieName = sessionCookieName(isSecure(url));
      const token = parseCookies(req.headers.get("cookie"))[cookieName];
      const s = token ? await auth.session(token) : null;
      if (s?.refreshed) extraHeaders.push(["set-cookie", sessionCookie(url, token!)]);
      else if (token && !s) extraHeaders.push(["set-cookie", clearCookie(url)]);
      const user = s?.user ?? null;

      if (route.access !== "public") {
        if (!user) throw new BuilderError("unauthorized", "Please sign in.");
        if (route.access !== "authenticated" && !can(user, route.access)) throw new BuilderError("forbidden", "You do not have permission to do this.");
      }

      const ctx: AdminContext = {
        req,
        url,
        params: params!,
        query: url.searchParams,
        user,
        ip,
        can: (p) => can(user, p),
        require: (p) => {
          if (!can(user, p)) throw new BuilderError("forbidden", "You do not have permission to do this.");
        },
        body: (schema) => readJson(req, schema, opts.maxJsonBytes),
        audit: async (action, target, meta) => {
          await services.audit.record({ action, ...(user ? { actor: { id: user.id, email: user.email } } : {}), ...(target ? { target } : {}), ip, ...(meta ? { meta } : {}) });
        },
        services,
        setHeader: (name, value) => void extraHeaders.push([name.toLowerCase(), value]),
      };
      const out = await route.handler(ctx);
      // Re-wrap handler responses so headers are mutable (Response.redirect / fetch results are not).
      const res = out instanceof Response ? new Response(out.body, out) : json(out);
      for (const [k, v] of extraHeaders) k === "set-cookie" ? res.headers.append(k, v) : res.headers.set(k, v);
      return res;
    } catch (e) {
      const res = errorResponse(e, opts.onError);
      for (const [k, v] of extraHeaders) if (k === "set-cookie") res.headers.append(k, v);
      return res;
    }
  };

  return Object.assign(handler, {
    services,
    routes: table.map(({ method, path, access }) => ({ method, path, access })),
    permissions,
  });
}
