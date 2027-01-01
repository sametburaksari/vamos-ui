// Typed client for the admin API (browser or server). Sends the CSRF header on writes and the
// session cookie (same-origin). Errors throw `AdminApiError` with the API's `code` so a UI can show
// `messages[locale].errors[code]`.

import type { VamosDoc, BlockNode } from "@vamos-ui/react/blocks/schema";
import type { AuditEntry, LibraryItem, LibraryItemInput, MediaAsset, Menu, MenuInput, PageCreate, PageMetaPatch, PageRevision, PageStatus, Redirect, RedirectInput, SiteSettings } from "../model/schemas";
import type { PublicUser } from "../auth/auth";
import type { Permission, Role } from "../auth/roles";
import type { ErrorIssue } from "../errors";
import type { DocIssue } from "../doc/ops";
import type { PageSummary, RevisionSummary, StoredPage } from "../repo/pages";
import type { AdminNavItem } from "./admin-api";

export interface SessionInfo {
  setupRequired: boolean;
  user: PublicUser | null;
  permissions: Permission[];
  assignableRoles: Role[];
  nav: AdminNavItem[];
  csrfHeader: string;
  features: { media: boolean; preview: boolean; mail: boolean };
}

export interface BlockInfo {
  type: string;
  title: string;
  description?: string;
  category: string;
  region: string;
  icon?: string;
  keywords?: string[];
  variants?: string[];
  defaultVariant?: string;
  slots?: Record<string, { label?: string; allow?: string[]; min?: number; max?: number }>;
  supports: Record<string, unknown>;
  version: number;
}

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: ErrorIssue[],
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

type Q = Record<string, string | number | boolean | undefined>;
const qs = (q: Q = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};
const enc = encodeURIComponent;

export type AdminClient = ReturnType<typeof createAdminClient>;

export function createAdminClient(baseUrl = "/admin/api", fetchImpl?: typeof fetch) {
  const f = fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const base = baseUrl.replace(/\/+$/, "");

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    let payload: BodyInit | undefined;
    if (method !== "GET") headers["x-vamos-csrf"] = "1";
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await f(`${base}${path}`, { method, headers, credentials: "same-origin", ...(payload !== undefined ? { body: payload } : {}) });
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    let data: unknown = undefined;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      /* non-JSON */
    }
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string; issues?: ErrorIssue[] } } | undefined)?.error;
      throw new AdminApiError(res.status, err?.code ?? "internal", err?.message ?? `Request failed (${res.status}).`, err?.issues);
    }
    return data as T;
  }

  return {
    /** Low-level call (extensions: `client.request("GET", "/commerce/orders")`). */
    request: call,

    session: () => call<SessionInfo>("GET", "/session"),
    setup: (input: { email: string; name: string; password: string; siteName: string; locale?: string; locales?: string[]; setupToken?: string }) => call<{ user: PublicUser }>("POST", "/setup", input),
    login: (email: string, password: string) => call<{ user: PublicUser }>("POST", "/login", { email, password }),
    logout: () => call<void>("POST", "/logout", {}),
    logoutAll: () => call<void>("POST", "/logout-all", {}),
    forgotPassword: (email: string) => call<{ ok: true }>("POST", "/password/forgot", { email }),
    resetPassword: (token: string, password: string) => call<{ ok: true }>("POST", "/password/reset", { token, password }),
    acceptInvite: (token: string, password: string, name?: string) => call<{ user: PublicUser }>("POST", "/invite/accept", { token, password, ...(name ? { name } : {}) }),
    changePassword: (current: string, password: string) => call<{ ok: true }>("POST", "/me/password", { current, password }),
    updateMe: (patch: { name?: string; locale?: string }) => call<PublicUser>("PATCH", "/me", patch),

    users: {
      list: () => call<PublicUser[]>("GET", "/users"),
      invite: (input: { email: string; name: string; role: Role; locale?: string }) => call<PublicUser>("POST", "/users/invite", input),
      update: (id: string, patch: { name?: string; role?: Role; status?: "active" | "disabled"; locale?: string }) => call<PublicUser>("PATCH", `/users/${enc(id)}`, patch),
      remove: (id: string) => call<void>("DELETE", `/users/${enc(id)}`),
    },

    site: {
      get: () => call<SiteSettings & { version: number }>("GET", "/site"),
      /** Deep-merge patch; `null` removes a key. */
      update: (patch: Record<string, unknown>, baseVersion?: number) => call<SiteSettings & { version: number }>("PATCH", "/site", { ...patch, ...(baseVersion !== undefined ? { baseVersion } : {}) }),
    },

    blocks: () => call<BlockInfo[]>("GET", "/blocks"),
    validate: (doc: VamosDoc) => call<{ ok: boolean; issues: DocIssue[] }>("POST", "/validate", { doc }),

    pages: {
      list: (filter: { status?: PageStatus; template?: boolean; q?: string } = {}) => call<PageSummary[]>("GET", `/pages${qs(filter)}`),
      create: (input: PageCreate) => call<StoredPage>("POST", "/pages", input),
      get: (id: string) => call<StoredPage>("GET", `/pages/${enc(id)}`),
      updateMeta: (id: string, patch: PageMetaPatch, baseVersion?: number) => call<StoredPage>("PATCH", `/pages/${enc(id)}`, { ...patch, ...(baseVersion !== undefined ? { baseVersion } : {}) }),
      remove: (id: string) => call<void>("DELETE", `/pages/${enc(id)}`),
      saveDraft: (id: string, doc: VamosDoc, o: { baseVersion?: number; autosave?: boolean } = {}) => call<StoredPage>("PUT", `/pages/${enc(id)}/draft`, { doc, ...o }),
      publish: (id: string, baseVersion?: number) => call<StoredPage>("POST", `/pages/${enc(id)}/publish`, baseVersion !== undefined ? { baseVersion } : {}),
      unpublish: (id: string) => call<StoredPage>("POST", `/pages/${enc(id)}/unpublish`, {}),
      schedule: (id: string, publishAt: string) => call<StoredPage>("POST", `/pages/${enc(id)}/schedule`, { publishAt }),
      cancelSchedule: (id: string) => call<StoredPage>("DELETE", `/pages/${enc(id)}/schedule`),
      revisions: (id: string) => call<RevisionSummary[]>("GET", `/pages/${enc(id)}/revisions`),
      revision: (id: string, rev: string) => call<PageRevision>("GET", `/pages/${enc(id)}/revisions/${enc(rev)}`),
      restore: (id: string, rev: string) => call<StoredPage>("POST", `/pages/${enc(id)}/revisions/${enc(rev)}/restore`, {}),
      previewToken: (id: string) => call<{ token: string; expiresAt: string }>("POST", `/pages/${enc(id)}/preview`, {}),
    },

    library: {
      list: (filter: { kind?: "section" | "template"; global?: boolean } = {}) => call<LibraryItem[]>("GET", `/library${qs(filter)}`),
      create: (input: LibraryItemInput) => call<LibraryItem>("POST", "/library", input),
      get: (id: string) => call<LibraryItem>("GET", `/library/${enc(id)}`),
      update: (id: string, input: Partial<LibraryItemInput>) => call<LibraryItem>("PUT", `/library/${enc(id)}`, input),
      remove: (id: string) => call<void>("DELETE", `/library/${enc(id)}`),
      instantiate: (id: string, mode: "copy" | "linked" = "copy") => call<{ nodes: BlockNode[] }>("POST", `/library/${enc(id)}/instantiate`, { mode }),
    },

    menus: {
      list: () => call<Menu[]>("GET", "/menus"),
      create: (input: MenuInput) => call<Menu>("POST", "/menus", input),
      get: (id: string) => call<Menu>("GET", `/menus/${enc(id)}`),
      update: (id: string, input: MenuInput) => call<Menu>("PUT", `/menus/${enc(id)}`, input),
      remove: (id: string) => call<void>("DELETE", `/menus/${enc(id)}`),
    },

    redirects: {
      list: () => call<Redirect[]>("GET", "/redirects"),
      save: (input: RedirectInput) => call<Redirect>("POST", "/redirects", input),
      remove: (id: string) => call<void>("DELETE", `/redirects/${enc(id)}`),
    },

    media: {
      list: (q: { q?: string; type?: string; cursor?: string; limit?: number } = {}) => call<{ items: MediaAsset[]; cursor?: string }>("GET", `/media${qs(q)}`),
      upload: (file: Blob, o: { filename?: string; alt?: string } = {}) => {
        const form = new FormData();
        form.set("file", file, o.filename ?? (file instanceof File ? file.name : "upload"));
        if (o.alt) form.set("alt", o.alt);
        return call<MediaAsset>("POST", "/media", form);
      },
      get: (id: string) => call<MediaAsset>("GET", `/media/${enc(id)}`),
      update: (id: string, patch: { alt?: MediaAsset["alt"]; filename?: string }) => call<MediaAsset>("PATCH", `/media/${enc(id)}`, patch),
      remove: (id: string) => call<void>("DELETE", `/media/${enc(id)}`),
    },

    audit: {
      list: (q: { limit?: number; cursor?: string; action?: string } = {}) => call<{ items: AuditEntry[]; cursor?: string }>("GET", `/audit${qs(q)}`),
    },
  };
}
