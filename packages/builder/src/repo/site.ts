// Site settings, library (sections/templates), menus, redirects and the audit log over DataStore.

import { listAll, newId, isConflict, type DataStore } from "@vamos-ui/react/data";
import type { BlockNode, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { BuilderError, parseOrThrow } from "../errors";
import { cloneWithFreshIds, GLOBAL_SECTION_TYPE } from "../doc/ops";
import { newBlockId } from "../doc/ids";
import {
  LibraryItemInputSchema,
  MenuInputSchema,
  RedirectInputSchema,
  SiteSettingsSchema,
  normalizePath,
  type AuditEntry,
  type LibraryItem,
  type LibraryItemInput,
  type Menu,
  type MenuInput,
  type Redirect,
  type RedirectInput,
  type SiteSettings,
  type SiteSettingsInput,
} from "../model/schemas";
import { COLLECTIONS as C, systemClock, timeKey, type Clock } from "./collections";

const SETTINGS_KEY = "site";

function deepMerge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch) || base === null || typeof base !== "object" || Array.isArray(base)) return patch;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (k === "__proto__" || k === "constructor") continue;
    if (v === null) delete out[k];
    else out[k] = deepMerge(out[k], v);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------

export type SettingsRepo = ReturnType<typeof settingsRepo>;

export function settingsRepo(store: DataStore, opts: { now?: Clock } = {}) {
  const now = opts.now ?? systemClock;
  const repo = {
    async get(): Promise<(SiteSettings & { version: number }) | null> {
      const rec = await store.get<SiteSettings>(C.settings, SETTINGS_KEY);
      return rec ? { ...rec.value, version: rec.version } : null;
    },
    /** Replaces the settings (validated; defaults filled in). */
    async save(input: SiteSettingsInput, o: { actor?: string; baseVersion?: number } = {}): Promise<SiteSettings & { version: number }> {
      const data = parseOrThrow(SiteSettingsSchema, { ...input, updatedAt: now().toISOString(), ...(o.actor ? { updatedBy: o.actor } : {}) });
      const cur = await store.get(C.settings, SETTINGS_KEY);
      const expected = o.baseVersion ?? cur?.version ?? 0;
      try {
        const rec = await store.put(C.settings, SETTINGS_KEY, data, { ifVersion: expected });
        return { ...data, version: rec.version };
      } catch (e) {
        if (isConflict(e)) throw new BuilderError("conflict", "The settings were changed by someone else. Reload and try again.");
        throw e;
      }
    },
    /** Deep-merges a partial update (`null` removes a key; arrays are replaced). */
    async patch(patch: Record<string, unknown>, o: { actor?: string; baseVersion?: number } = {}): Promise<SiteSettings & { version: number }> {
      const cur = await repo.get();
      if (!cur) throw new BuilderError("not_found", "The site is not set up yet.");
      const { version, ...value } = cur;
      return repo.save(deepMerge(value, patch) as SiteSettingsInput, { actor: o.actor, baseVersion: o.baseVersion ?? version });
    },
  };
  return repo;
}

// ---------------------------------------------------------------------------------------------

export type LibraryRepo = ReturnType<typeof libraryRepo>;

export function libraryRepo(store: DataStore, opts: { now?: Clock } = {}) {
  const now = opts.now ?? systemClock;
  const repo = {
    async list(filter: { kind?: "section" | "template"; global?: boolean } = {}): Promise<LibraryItem[]> {
      return (await listAll<LibraryItem>(store, C.library)).map((r) => r.value).filter((i) => (!filter.kind || i.kind === filter.kind) && (filter.global === undefined || i.global === filter.global));
    },
    async get(id: string): Promise<LibraryItem | null> {
      return (await store.get<LibraryItem>(C.library, id))?.value ?? null;
    },
    async create(input: LibraryItemInput, actor?: string): Promise<LibraryItem> {
      const data = parseOrThrow(LibraryItemInputSchema, input);
      if (data.blocks.some((b) => b.type === GLOBAL_SECTION_TYPE)) throw new BuilderError("validation_failed", "A library item cannot contain a linked section.");
      const at = now().toISOString();
      const item: LibraryItem = { ...data, id: newId("lib"), createdAt: at, updatedAt: at, ...(actor ? { updatedBy: actor } : {}) };
      await store.put(C.library, item.id, item, { ifVersion: 0 });
      return item;
    },
    async update(id: string, input: Partial<LibraryItemInput>, actor?: string): Promise<LibraryItem> {
      const cur = await store.get<LibraryItem>(C.library, id);
      if (!cur) throw new BuilderError("not_found", "Library item not found.");
      const { id: _i, createdAt, updatedAt: _u, updatedBy: _b, ...rest } = cur.value;
      const data = parseOrThrow(LibraryItemInputSchema, { ...rest, ...input });
      if (data.blocks.some((b) => b.type === GLOBAL_SECTION_TYPE)) throw new BuilderError("validation_failed", "A library item cannot contain a linked section.");
      const item: LibraryItem = { ...data, id, createdAt, updatedAt: now().toISOString(), ...(actor ? { updatedBy: actor } : {}) };
      try {
        await store.put(C.library, id, item, { ifVersion: cur.version });
      } catch (e) {
        if (isConflict(e)) throw new BuilderError("conflict", "This item was changed by someone else.");
        throw e;
      }
      return item;
    },
    async remove(id: string): Promise<boolean> {
      return store.delete(C.library, id);
    },
    /**
     * Nodes to insert for a library item: fresh-id copies, or (linked sections) one
     * `global-section` node that renders the item's current blocks.
     */
    async instantiate(id: string, mode: "copy" | "linked" = "copy"): Promise<BlockNode[]> {
      const item = await repo.get(id);
      if (!item) throw new BuilderError("not_found", "Library item not found.");
      if (mode === "linked") {
        if (!item.global) throw new BuilderError("bad_request", "Only global sections can be inserted as linked.");
        return [{ id: newBlockId(), type: GLOBAL_SECTION_TYPE, v: 1, props: { ref: item.id } }];
      }
      return item.blocks.map((b) => cloneWithFreshIds(b));
    },
  };
  return repo;
}

/**
 * Replaces every `global-section` node by the referenced library blocks (ids prefixed with the
 * reference id so two uses on one page stay unique). Missing references are dropped.
 */
export async function expandGlobalSections(doc: VamosDoc, lookup: (id: string) => Promise<LibraryItem | null>): Promise<VamosDoc> {
  const cache = new Map<string, Promise<LibraryItem | null>>();
  const get = (id: string) => {
    let p = cache.get(id);
    if (!p) cache.set(id, (p = lookup(id)));
    return p;
  };
  const prefixIds = (node: BlockNode, prefix: string): BlockNode => ({
    ...node,
    id: `${prefix}-${node.id}`.slice(0, 64),
    ...(node.slots ? { slots: Object.fromEntries(Object.entries(node.slots).map(([k, list]) => [k, list.map((n) => prefixIds(n, prefix))])) } : {}),
  });
  const expandList = async (list: BlockNode[] | undefined): Promise<BlockNode[] | undefined> => {
    if (!list) return list;
    const out: BlockNode[] = [];
    for (const node of list) {
      if (node.type === GLOBAL_SECTION_TYPE) {
        const ref = typeof node.props?.ref === "string" ? node.props.ref : "";
        const item = ref ? await get(ref) : null;
        if (item && !node.hidden) out.push(...item.blocks.map((b) => prefixIds({ ...b, ...(node.schedule ? { schedule: node.schedule } : {}) }, node.id)));
        continue;
      }
      if (node.slots) {
        const slots: Record<string, BlockNode[]> = {};
        for (const [k, v] of Object.entries(node.slots)) slots[k] = (await expandList(v)) ?? [];
        out.push({ ...node, slots });
      } else out.push(node);
    }
    return out;
  };
  const next: VamosDoc = { ...doc, blocks: (await expandList(doc.blocks)) ?? [] };
  if (doc.layout) {
    next.layout = {};
    for (const r of ["header", "footer", "overlay"] as const) if (doc.layout[r]) next.layout[r] = await expandList(doc.layout[r]);
  }
  return next;
}

// ---------------------------------------------------------------------------------------------

export type MenusRepo = ReturnType<typeof menusRepo>;

export function menusRepo(store: DataStore, opts: { now?: Clock } = {}) {
  const now = opts.now ?? systemClock;
  const repo = {
    async list(): Promise<Menu[]> {
      return (await listAll<Menu>(store, C.menus)).map((r) => r.value);
    },
    async get(id: string): Promise<Menu | null> {
      return (await store.get<Menu>(C.menus, id))?.value ?? null;
    },
    async byLocation(location: string): Promise<Menu | null> {
      return (await repo.list()).find((m) => m.location === location) ?? null;
    },
    async create(input: MenuInput): Promise<Menu> {
      const data = parseOrThrow(MenuInputSchema, input);
      const menu: Menu = { ...data, id: newId("menu"), updatedAt: now().toISOString() };
      await store.put(C.menus, menu.id, menu, { ifVersion: 0 });
      return menu;
    },
    async update(id: string, input: MenuInput): Promise<Menu> {
      const cur = await store.get<Menu>(C.menus, id);
      if (!cur) throw new BuilderError("not_found", "Menu not found.");
      const data = parseOrThrow(MenuInputSchema, input);
      const menu: Menu = { ...data, id, updatedAt: now().toISOString() };
      try {
        await store.put(C.menus, id, menu, { ifVersion: cur.version });
      } catch (e) {
        if (isConflict(e)) throw new BuilderError("conflict", "This menu was changed by someone else.");
        throw e;
      }
      return menu;
    },
    async remove(id: string): Promise<boolean> {
      return store.delete(C.menus, id);
    },
  };
  return repo;
}

// ---------------------------------------------------------------------------------------------

export type RedirectsRepo = ReturnType<typeof redirectsRepo>;

/** Redirect ids are the normalized `from` path, base64url-encoded (safe in URLs). */
export const redirectId = (from: string) => btoa(String.fromCharCode(...new TextEncoder().encode(normalizePath(from)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function redirectsRepo(store: DataStore, opts: { now?: Clock } = {}) {
  const now = opts.now ?? systemClock;
  return {
    async list(): Promise<Redirect[]> {
      return (await listAll<Redirect>(store, C.redirects)).map((r) => r.value);
    },
    /** Exact match on the normalized path. */
    async match(path: string): Promise<Redirect | null> {
      return (await store.get<Redirect>(C.redirects, normalizePath(path)))?.value ?? null;
    },
    /** Creates or replaces the redirect for `from`. Rejects chains that loop back. */
    async upsert(input: RedirectInput, actor?: string): Promise<Redirect> {
      const data = parseOrThrow(RedirectInputSchema, input);
      const from = normalizePath(data.from);
      // Follow the chain from `to`; refuse if it returns to `from`.
      let hop = data.to.startsWith("/") ? normalizePath(data.to) : null;
      for (let i = 0; hop && i < 20; i++) {
        if (hop === from) throw new BuilderError("validation_failed", "This redirect would create a loop.", [{ path: "to", message: "Loops back to the source." }]);
        const next = (await store.get<Redirect>(C.redirects, hop))?.value;
        hop = next && next.to.startsWith("/") ? normalizePath(next.to) : null;
      }
      const r: Redirect = { ...data, from, id: redirectId(from), createdAt: now().toISOString(), ...(actor ? { createdBy: actor } : {}) };
      await store.put(C.redirects, from, r);
      return r;
    },
    async remove(id: string): Promise<boolean> {
      let from: string;
      try {
        const b64 = id.replace(/-/g, "+").replace(/_/g, "/");
        from = new TextDecoder().decode(Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)));
      } catch {
        return false;
      }
      return store.delete(C.redirects, from);
    },
  };
}

// ---------------------------------------------------------------------------------------------

export type AuditLog = ReturnType<typeof auditLog>;

export function auditLog(store: DataStore, opts: { now?: Clock } = {}) {
  const now = opts.now ?? systemClock;
  return {
    async record(entry: Omit<AuditEntry, "id" | "at">): Promise<AuditEntry> {
      const at = now();
      const id = timeKey(at);
      const e: AuditEntry = { id, at: at.toISOString(), ...entry };
      await store.put(C.audit, id, e);
      return e;
    },
    /** Newest first. */
    async list(o: { limit?: number; cursor?: string; action?: string; actorId?: string } = {}): Promise<{ items: AuditEntry[]; cursor?: string }> {
      const page = await store.list<AuditEntry>(C.audit, { reverse: true, limit: o.limit ?? 50, cursor: o.cursor });
      const items = page.items.map((r) => r.value).filter((e) => (!o.action || e.action.startsWith(o.action)) && (!o.actorId || e.actor?.id === o.actorId));
      return { items, ...(page.cursor ? { cursor: page.cursor } : {}) };
    },
  };
}
