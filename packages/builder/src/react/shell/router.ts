// Client routing for the admin, framework-free: path matching (pure, unit-tested) plus a tiny
// History API store the React shell subscribes to. Paths are relative to `basePath`
// ("/admin/pages/pg_1/edit" → "pages/pg_1/edit").

import type { AdminScreen, AdminUiExtension } from "./extension";

export type CoreRouteName =
  | "dashboard"
  | "pages"
  | "editor"
  | "library"
  | "menus"
  | "media"
  | "redirects"
  | "users"
  | "settings"
  | "activity"
  | "account"
  | "login"
  | "setup"
  | "forgot"
  | "reset"
  | "invite";

/** Screens shown without a session (or used to get one). */
export const PUBLIC_ROUTES: readonly CoreRouteName[] = ["login", "setup", "forgot", "reset", "invite"];

const CORE_PATTERNS: [string, CoreRouteName][] = [
  ["", "dashboard"],
  ["pages", "pages"],
  ["pages/:id/edit", "editor"],
  ["library", "library"],
  ["menus", "menus"],
  ["media", "media"],
  ["redirects", "redirects"],
  ["users", "users"],
  ["settings", "settings"],
  ["activity", "activity"],
  ["account", "account"],
  ["login", "login"],
  ["setup", "setup"],
  ["forgot", "forgot"],
  ["reset", "reset"],
  ["invite", "invite"],
];

export type ResolvedRoute =
  | { kind: "core"; name: CoreRouteName; params: Record<string, string> }
  | { kind: "extension"; extension: AdminUiExtension; screen: AdminScreen; params: Record<string, string> }
  | { kind: "not-found"; path: string };

export const trimSlashes = (p: string) => p.replace(/^\/+|\/+$/g, "");

/** `/admin/` → `/admin`; `""` → `""` (mounted at the root). */
export function normalizeBase(basePath: string): string {
  const b = trimSlashes(basePath);
  return b ? `/${b}` : "";
}

/** Path inside the admin, without slashes at either end; `null` when `pathname` is outside `basePath`. */
export function relativePath(pathname: string, basePath: string): string | null {
  const base = normalizeBase(basePath);
  const path = pathname.split(/[?#]/)[0] ?? "";
  if (base && path !== base && !path.startsWith(`${base}/`)) return null;
  return trimSlashes(path.slice(base.length));
}

/** Matches `orders/:id` against `orders/ord_1` → `{ id: "ord_1" }`. Segments are decoded. */
export function matchPattern(pattern: string, rel: string): Record<string, string> | null {
  const ps = trimSlashes(pattern).split("/").filter(Boolean);
  const ss = trimSlashes(rel).split("/").filter(Boolean);
  if (ps.length !== ss.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!;
    const s = ss[i]!;
    if (p.startsWith(":")) {
      try {
        params[p.slice(1)] = decodeURIComponent(s);
      } catch {
        params[p.slice(1)] = s;
      }
    } else if (p !== s) return null;
  }
  return params;
}

/** Resolves a relative admin path to a core screen, an extension screen or not-found. */
export function resolveRoute(rel: string, extensions: readonly AdminUiExtension[] = []): ResolvedRoute {
  const path = trimSlashes(rel);
  for (const [pattern, name] of CORE_PATTERNS) {
    const params = matchPattern(pattern, path);
    if (params) return { kind: "core", name, params };
  }
  const [first, ...rest] = path.split("/");
  const ext = extensions.find((e) => e.id === first);
  if (ext) {
    const sub = rest.join("/");
    // Static patterns win over parameterised ones ("orders/new" before "orders/:id").
    const ranked = [...ext.screens].sort((a, b) => paramCount(a.path) - paramCount(b.path));
    for (const screen of ranked) {
      const params = matchPattern(screen.path, sub);
      if (params) return { kind: "extension", extension: ext, screen, params };
    }
  }
  return { kind: "not-found", path };
}

const paramCount = (pattern: string) => trimSlashes(pattern).split("/").filter((s) => s.startsWith(":")).length;

/** Joins the base path and a relative admin path: `adminHref("/admin", "pages")` → `/admin/pages`. */
export function adminHref(basePath: string, rel = ""): string {
  const base = normalizeBase(basePath);
  const [pathPart, ...q] = rel.split("?");
  const p = trimSlashes(pathPart ?? "");
  const path = p ? `${base}/${p}` : base || "/";
  return q.length ? `${path}?${q.join("?")}` : path;
}

/** Localized text from `string | Record<locale, string>`. */
export function pickText(v: string | Partial<Record<string, string>> | undefined, locale: string): string {
  if (v === undefined) return "";
  if (typeof v === "string") return v;
  const base = locale.split("-")[0]!.toLowerCase();
  return v[locale] ?? v[base] ?? v.en ?? Object.values(v)[0] ?? "";
}

// ---------------------------------------------------------------------------------------------
// Location store (History API)

export interface LocationSnapshot {
  pathname: string;
  search: string;
}

export interface LocationStore {
  get(): LocationSnapshot;
  subscribe(cb: () => void): () => void;
  navigate(href: string, opts?: { replace?: boolean }): void;
}

/** One store per AdminApp; listens to `popstate` while subscribed. */
export function createLocationStore(initial?: string): LocationStore {
  const read = (): LocationSnapshot =>
    typeof window === "undefined" ? parseHref(initial ?? "/") : { pathname: window.location.pathname, search: window.location.search };
  let snap = read();
  const listeners = new Set<() => void>();
  const emit = () => {
    const next = read();
    if (next.pathname === snap.pathname && next.search === snap.search) return;
    snap = next;
    listeners.forEach((l) => l());
  };
  const onPop = () => emit();
  return {
    get: () => snap,
    subscribe(cb) {
      listeners.add(cb);
      if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("popstate", onPop);
      return () => {
        listeners.delete(cb);
        if (!listeners.size && typeof window !== "undefined") window.removeEventListener("popstate", onPop);
      };
    },
    navigate(href, opts) {
      if (typeof window === "undefined") return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) {
        window.location.assign(url.href);
        return;
      }
      if (opts?.replace) window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      else window.history.pushState(null, "", url.pathname + url.search + url.hash);
      emit();
    },
  };
}

function parseHref(href: string): LocationSnapshot {
  const i = href.indexOf("?");
  return i < 0 ? { pathname: href, search: "" } : { pathname: href.slice(0, i), search: href.slice(i) };
}
