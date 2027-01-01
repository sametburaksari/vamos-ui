// Pages over DataStore: CRUD, slug uniqueness per locale, draft autosave, publish / unpublish /
// schedule, revisions (every publish + capped autosaves) and restore. Writes use compare-and-set
// so two editors (or an editor and the scheduler) never overwrite each other silently.

import { VamosDocSchema } from "@vamos-ui/react/blocks/schema";
import type { BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { isConflict, listAll, newId, type DataStore } from "@vamos-ui/react/data";
import { BuilderError, parseOrThrow } from "../errors";
import { validateDoc } from "../doc/ops";
import { PageCreateSchema, PageMetaPatchSchema, type Page, type PageCreate, type PageMetaPatch, type PageRevision, type PageStatus, type RevisionKind } from "../model/schemas";
import { COLLECTIONS as C, systemClock, timeKey, type Clock } from "./collections";

export type StoredPage = Page & { /** DataStore record version (pass back as `baseVersion`). */ version: number };
export type PageSummary = Omit<StoredPage, "draft" | "published" | "scheduled">;
export type RevisionSummary = Omit<PageRevision, "doc">;

export interface PagesRepoOptions {
  now?: Clock;
  /** Strict validation on publish. */
  registry?: BlockRegistry;
  /** Publish revisions kept per page. Default 50. */
  publishRevisions?: number;
  /** Autosave revisions kept per page. Default 20. */
  autosaveRevisions?: number;
  /** Min time between two autosave revisions. Default 60 s. */
  autosaveIntervalMs?: number;
  /** Max JSON size of one doc. Default 2 MB. */
  maxDocBytes?: number;
}

export interface WriteOptions {
  /** Expected record version; a mismatch throws `conflict`. */
  baseVersion?: number;
  /** User id for updatedBy / revision author. */
  actor?: string;
}

const slugKey = (locale: string, slug: string) => `${locale}|/${slug}`;
const scheduleKey = (at: string, pageId: string) => `${new Date(at).toISOString()}|${pageId}`;
const sameDoc = (a: VamosDoc | null, b: VamosDoc | null) => JSON.stringify(a) === JSON.stringify(b);
const statusOf = (p: Pick<Page, "scheduled" | "published">): PageStatus => (p.scheduled ? "scheduled" : p.published ? "published" : "draft");
const strip = ({ version: _v, ...page }: StoredPage): Page => page;

export type PagesRepo = ReturnType<typeof pagesRepo>;

export function pagesRepo(store: DataStore, opts: PagesRepoOptions = {}) {
  const now = opts.now ?? systemClock;
  const maxBytes = opts.maxDocBytes ?? 2_000_000;
  const publishCap = opts.publishRevisions ?? 50;
  const autosaveCap = opts.autosaveRevisions ?? 20;
  const autosaveEvery = opts.autosaveIntervalMs ?? 60_000;

  function checkDoc(doc: unknown): VamosDoc {
    const size = new TextEncoder().encode(JSON.stringify(doc ?? null)).length;
    if (size > maxBytes) throw new BuilderError("payload_too_large", `The page is larger than ${Math.round(maxBytes / 1000)} kB.`);
    return parseOrThrow(VamosDocSchema, doc, "The page document is not valid.");
  }

  async function load(id: string): Promise<StoredPage | null> {
    const rec = await store.get<Page>(C.pages, id);
    return rec ? { ...rec.value, version: rec.version } : null;
  }

  async function mustLoad(id: string): Promise<StoredPage> {
    const p = await load(id);
    if (!p) throw new BuilderError("not_found", "Page not found.");
    return p;
  }

  /** Writes with CAS on `expected`; conflicts become `conflict` errors. */
  async function write(page: Page, expected: number): Promise<StoredPage> {
    try {
      const rec = await store.put<Page>(C.pages, page.id, page, { ifVersion: expected });
      return { ...rec.value, version: rec.version };
    } catch (e) {
      if (isConflict(e)) throw new BuilderError("conflict", "Someone else changed this page. Reload to see the latest version.");
      throw e;
    }
  }

  /** Claims slug keys for `pageId`; returns the keys newly written (for rollback). */
  async function claimSlugs(pageId: string, slugs: Record<string, string>): Promise<string[]> {
    const claimed: string[] = [];
    for (const [locale, slug] of Object.entries(slugs)) {
      const key = slugKey(locale, slug);
      for (let attempt = 0; ; attempt++) {
        const existing = await store.get<{ pageId: string }>(C.pageSlugs, key);
        if (existing?.value.pageId === pageId) break;
        // A stale entry (its page is gone) may be taken over.
        if (existing && (await store.get(C.pages, existing.value.pageId))) {
          await releaseSlugs(claimed);
          throw new BuilderError("slug_taken", `The address /${slug} is already used in ${locale}.`, [{ path: `slugs.${locale}`, message: "Already used by another page." }]);
        }
        try {
          await store.put(C.pageSlugs, key, { pageId }, { ifVersion: existing?.version ?? 0 });
          claimed.push(key);
          break;
        } catch (e) {
          if (!isConflict(e) || attempt > 3) throw e;
        }
      }
    }
    return claimed;
  }

  async function releaseSlugs(keys: string[]): Promise<void> {
    for (const k of keys) await store.delete(C.pageSlugs, k).catch(() => false);
  }

  async function addRevision(page: Page, kind: RevisionKind, doc: VamosDoc, actor?: string): Promise<void> {
    const at = now();
    const rev: PageRevision = { id: timeKey(at), pageId: page.id, kind, doc, title: page.title, createdAt: at.toISOString(), ...(actor ? { createdBy: actor } : {}) };
    await store.put(C.revisions, `${page.id}/${rev.id}`, rev);
    const cap = kind === "publish" ? publishCap : autosaveCap;
    const same = (await listAll<PageRevision>(store, C.revisions, { prefix: `${page.id}/` })).filter((r) => (kind === "publish" ? r.value.kind === "publish" : r.value.kind !== "publish"));
    for (const old of same.slice(0, Math.max(0, same.length - cap))) await store.delete(C.revisions, old.key);
  }

  async function lastAutosaveAt(pageId: string): Promise<number | null> {
    const page = await store.list<PageRevision>(C.revisions, { prefix: `${pageId}/`, reverse: true, limit: 50 });
    const hit = page.items.find((r) => r.value.kind === "autosave");
    return hit ? Date.parse(hit.value.createdAt) : null;
  }

  const summary = (p: StoredPage): PageSummary => {
    const { draft: _d, published: _p, scheduled: _s, ...rest } = p;
    return rest;
  };

  const repo = {
    get: load,

    async findBySlug(locale: string, slug: string): Promise<StoredPage | null> {
      const idx = await store.get<{ pageId: string }>(C.pageSlugs, slugKey(locale, slug));
      if (!idx) return null;
      const page = await load(idx.value.pageId);
      return page && page.slugs[locale] === slug ? page : null;
    },

    async list(filter: { status?: PageStatus; template?: boolean; q?: string; parentId?: string | null } = {}): Promise<PageSummary[]> {
      const all = await listAll<Page>(store, C.pages);
      const q = filter.q?.trim().toLocaleLowerCase();
      return all
        .map((r) => ({ ...r.value, version: r.version }))
        .filter((p) => (!filter.status || p.status === filter.status) && (filter.template === undefined || p.template === filter.template) && (filter.parentId === undefined || p.parentId === filter.parentId))
        .filter((p) => !q || [...(typeof p.title === "string" ? [p.title] : Object.values(p.title)), ...Object.values(p.slugs)].some((t) => t.toLocaleLowerCase().includes(q)))
        .map(summary)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    },

    async create(input: PageCreate, actor?: string): Promise<StoredPage> {
      const data = parseOrThrow(PageCreateSchema, input);
      let doc: VamosDoc = data.doc ? checkDoc(data.doc) : { version: 1, blocks: [] };
      if (data.fromPageId) doc = structuredClone((await mustLoad(data.fromPageId)).draft);
      if (data.parentId) await mustLoad(data.parentId);
      const at = now().toISOString();
      const page: Page = {
        id: newId("pg"),
        slugs: data.slugs,
        title: data.title as Page["title"],
        parentId: data.parentId ?? null,
        status: "draft",
        draft: doc,
        published: null,
        scheduled: null,
        publishAt: null,
        publishedAt: null,
        dirty: true,
        template: data.template ?? false,
        createdAt: at,
        updatedAt: at,
        ...(actor ? { createdBy: actor, updatedBy: actor } : {}),
      };
      const claimed = await claimSlugs(page.id, page.slugs);
      try {
        return await write(page, 0);
      } catch (e) {
        await releaseSlugs(claimed);
        throw e;
      }
    },

    async updateMeta(id: string, patch: PageMetaPatch, o: WriteOptions = {}): Promise<StoredPage> {
      const data = parseOrThrow(PageMetaPatchSchema, patch);
      const cur = await mustLoad(id);
      if (o.baseVersion !== undefined && o.baseVersion !== cur.version) throw new BuilderError("conflict", "Someone else changed this page. Reload to see the latest version.");
      if (data.parentId) {
        // No cycles in the page tree.
        for (let p: string | null = data.parentId, depth = 0; p; depth++) {
          if (p === id || depth > 50) throw new BuilderError("validation_failed", "A page cannot be its own parent.", [{ path: "parentId", message: "Creates a loop." }]);
          p = (await mustLoad(p)).parentId;
        }
      }
      const next: Page = {
        ...strip(cur),
        ...(data.title !== undefined ? { title: data.title as Page["title"] } : {}),
        ...(data.slugs !== undefined ? { slugs: data.slugs } : {}),
        ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
        ...(data.template !== undefined ? { template: data.template } : {}),
        updatedAt: now().toISOString(),
        ...(o.actor ? { updatedBy: o.actor } : {}),
      };
      const claimed = data.slugs ? await claimSlugs(id, data.slugs) : [];
      let saved: StoredPage;
      try {
        saved = await write(next, cur.version);
      } catch (e) {
        await releaseSlugs(claimed);
        throw e;
      }
      if (data.slugs) {
        const keep = new Set(Object.entries(data.slugs).map(([l, s]) => slugKey(l, s)));
        await releaseSlugs(Object.entries(cur.slugs).map(([l, s]) => slugKey(l, s)).filter((k) => !keep.has(k)));
      }
      return saved;
    },

    /** Saves the working draft. `autosave` also records a (rate-limited, capped) autosave revision. */
    async saveDraft(id: string, doc: VamosDoc, o: WriteOptions & { autosave?: boolean } = {}): Promise<StoredPage> {
      const clean = checkDoc(doc);
      const cur = await mustLoad(id);
      if (o.baseVersion !== undefined && o.baseVersion !== cur.version) throw new BuilderError("conflict", "Someone else changed this page. Reload to see the latest version.");
      const next: Page = { ...strip(cur), draft: clean, dirty: !sameDoc(clean, cur.published), updatedAt: now().toISOString(), ...(o.actor ? { updatedBy: o.actor } : {}) };
      const saved = await write(next, cur.version);
      if (o.autosave !== false && !sameDoc(clean, cur.draft)) {
        const last = await lastAutosaveAt(id);
        if (last === null || now().getTime() - last >= autosaveEvery) await addRevision(saved, "autosave", clean, o.actor);
      }
      return saved;
    },

    async publish(id: string, o: WriteOptions = {}): Promise<StoredPage> {
      const cur = await mustLoad(id);
      if (o.baseVersion !== undefined && o.baseVersion !== cur.version) throw new BuilderError("conflict", "Someone else changed this page. Reload to see the latest version.");
      if (opts.registry) {
        const v = validateDoc(cur.draft, opts.registry);
        if (!v.ok) throw new BuilderError("validation_failed", "Fix the highlighted blocks before publishing.", v.issues.map((i) => ({ path: i.path, message: i.message, code: i.code })));
      }
      const at = now().toISOString();
      if (cur.publishAt) await store.delete(C.schedule, scheduleKey(cur.publishAt, id)).catch(() => false);
      const next: Page = { ...strip(cur), published: cur.draft, scheduled: null, publishAt: null, publishedAt: at, dirty: false, status: "published", updatedAt: at, ...(o.actor ? { updatedBy: o.actor } : {}) };
      const saved = await write(next, cur.version);
      await addRevision(saved, "publish", cur.draft, o.actor);
      return saved;
    },

    async unpublish(id: string, o: WriteOptions = {}): Promise<StoredPage> {
      const cur = await mustLoad(id);
      if (cur.publishAt) await store.delete(C.schedule, scheduleKey(cur.publishAt, id)).catch(() => false);
      const next: Page = { ...strip(cur), published: null, scheduled: null, publishAt: null, dirty: true, status: "draft", updatedAt: now().toISOString(), ...(o.actor ? { updatedBy: o.actor } : {}) };
      return write(next, cur.version);
    },

    /** Freezes the current draft to go live at `publishAt` (ISO with offset, in the future). */
    async schedule(id: string, publishAt: string, o: WriteOptions = {}): Promise<StoredPage> {
      const at = Date.parse(publishAt);
      if (!Number.isFinite(at)) throw new BuilderError("validation_failed", "Pick a valid date and time.", [{ path: "publishAt", message: "Invalid date." }]);
      if (at <= now().getTime()) throw new BuilderError("validation_failed", "Pick a time in the future.", [{ path: "publishAt", message: "Must be in the future." }]);
      const cur = await mustLoad(id);
      if (opts.registry) {
        const v = validateDoc(cur.draft, opts.registry);
        if (!v.ok) throw new BuilderError("validation_failed", "Fix the highlighted blocks before scheduling.", v.issues.map((i) => ({ path: i.path, message: i.message, code: i.code })));
      }
      if (cur.publishAt) await store.delete(C.schedule, scheduleKey(cur.publishAt, id)).catch(() => false);
      const iso = new Date(at).toISOString();
      const next: Page = { ...strip(cur), scheduled: cur.draft, publishAt: iso, status: "scheduled", updatedAt: now().toISOString(), ...(o.actor ? { updatedBy: o.actor } : {}) };
      const saved = await write(next, cur.version);
      await store.put(C.schedule, scheduleKey(iso, id), { pageId: id });
      return saved;
    },

    async cancelSchedule(id: string, o: WriteOptions = {}): Promise<StoredPage> {
      const cur = await mustLoad(id);
      if (cur.publishAt) await store.delete(C.schedule, scheduleKey(cur.publishAt, id)).catch(() => false);
      const next: Page = { ...strip(cur), scheduled: null, publishAt: null, updatedAt: now().toISOString(), ...(o.actor ? { updatedBy: o.actor } : {}) };
      next.status = statusOf(next);
      return write(next, cur.version);
    },

    /**
     * Makes a due scheduled publish live. Safe to call from many requests at once: exactly one
     * wins the compare-and-set and writes the revision. Returns the (possibly updated) page.
     */
    async promoteIfDue(id: string, at: Date = now()): Promise<StoredPage | null> {
      for (let attempt = 0; attempt < 5; attempt++) {
        const cur = await load(id);
        if (!cur || !cur.scheduled || !cur.publishAt || Date.parse(cur.publishAt) > at.getTime()) return cur;
        const next: Page = { ...strip(cur), published: cur.scheduled, scheduled: null, publishAt: null, publishedAt: cur.publishAt, status: "published", dirty: !sameDoc(cur.draft, cur.scheduled), updatedAt: at.toISOString() };
        try {
          const rec = await store.put<Page>(C.pages, id, next, { ifVersion: cur.version });
          await store.delete(C.schedule, scheduleKey(cur.publishAt, id)).catch(() => false);
          const saved = { ...rec.value, version: rec.version };
          await addRevision(saved, "publish", cur.scheduled, cur.updatedBy);
          return saved;
        } catch (e) {
          if (!isConflict(e)) throw e;
        }
      }
      return load(id);
    },

    /** Publishes every scheduled page that is due (call from a cron or on each request). */
    async publishDue(at: Date = now()): Promise<string[]> {
      const due = await listAll<{ pageId: string }>(store, C.schedule, { end: `${at.toISOString()}|~` });
      const done: string[] = [];
      for (const d of due) {
        const p = await repo.promoteIfDue(d.value.pageId, at);
        if (p?.status === "published") done.push(d.value.pageId);
        else if (!p || !p.publishAt) await store.delete(C.schedule, d.key).catch(() => false); // orphan
      }
      return done;
    },

    async remove(id: string): Promise<void> {
      const cur = await mustLoad(id);
      const children = (await listAll<Page>(store, C.pages)).filter((r) => r.value.parentId === id);
      for (const c of children) await store.put<Page>(C.pages, c.key, { ...c.value, parentId: cur.parentId }, { ifVersion: c.version }).catch(() => undefined);
      await store.delete(C.pages, id);
      await releaseSlugs(Object.entries(cur.slugs).map(([l, s]) => slugKey(l, s)));
      if (cur.publishAt) await store.delete(C.schedule, scheduleKey(cur.publishAt, id)).catch(() => false);
      for (const r of await listAll(store, C.revisions, { prefix: `${id}/` })) await store.delete(C.revisions, r.key);
    },

    async revisions(id: string): Promise<RevisionSummary[]> {
      const all = await listAll<PageRevision>(store, C.revisions, { prefix: `${id}/` });
      return all.reverse().map((r) => {
        const { doc: _d, ...rest } = r.value;
        return rest;
      });
    },

    async getRevision(id: string, revisionId: string): Promise<PageRevision | null> {
      return (await store.get<PageRevision>(C.revisions, `${id}/${revisionId}`))?.value ?? null;
    },

    /** Copies a revision into the draft (does not publish). The replaced draft is kept as a revision. */
    async restore(id: string, revisionId: string, o: WriteOptions = {}): Promise<StoredPage> {
      const rev = await repo.getRevision(id, revisionId);
      if (!rev) throw new BuilderError("not_found", "Revision not found.");
      const cur = await mustLoad(id);
      if (!sameDoc(cur.draft, rev.doc)) await addRevision(cur, "restore", cur.draft, o.actor);
      return repo.saveDraft(id, rev.doc, { ...o, autosave: false });
    },
  };
  return repo;
}

