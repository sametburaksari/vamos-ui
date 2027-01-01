import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { BuilderError } from "../errors";
import { sampleDoc, testRegistry } from "../test-fixtures";
import { pagesRepo } from "./pages";

const clock = (start = "2026-12-07T10:00:00Z") => {
  let t = Date.parse(start);
  const now = () => new Date(t);
  return { now, tick: (ms: number) => void (t += ms) };
};

const errCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuilderError) return e.code;
    throw e;
  }
  return "ok";
};

describe("pages repo", () => {
  it("creates pages and keeps slugs unique per locale", async () => {
    const store = memoryStore();
    const pages = pagesRepo(store);
    const about = await pages.create({ title: { en: "About", tr: "Hakkımızda" }, slugs: { en: "about", tr: "hakkimizda" } });
    expect(about.status).toBe("draft");
    expect(await errCode(pages.create({ title: "Other", slugs: { en: "about" } }))).toBe("slug_taken");
    // same slug in another locale is fine
    await pages.create({ title: "Hakkında", slugs: { tr: "about" } });
    expect((await pages.findBySlug("en", "about"))?.id).toBe(about.id);
    expect(await errCode(pages.create({ title: "Bad", slugs: { en: "Not A Slug" } }))).toBe("validation_failed");
  });

  it("frees old slugs on rename and refuses to take a used one", async () => {
    const pages = pagesRepo(memoryStore());
    const a = await pages.create({ title: "A", slugs: { en: "a" } });
    const b = await pages.create({ title: "B", slugs: { en: "b" } });
    await pages.updateMeta(a.id, { slugs: { en: "a-new" } });
    expect(await pages.findBySlug("en", "a")).toBeNull();
    expect((await pages.findBySlug("en", "a-new"))?.id).toBe(a.id);
    expect(await errCode(pages.updateMeta(b.id, { slugs: { en: "a-new" } }))).toBe("slug_taken");
    expect((await pages.findBySlug("en", "b"))?.id).toBe(b.id);
    // after deleting a, its slug can be reused
    await pages.remove(a.id);
    await pages.updateMeta(b.id, { slugs: { en: "a-new" } });
    expect((await pages.findBySlug("en", "a-new"))?.id).toBe(b.id);
  });

  it("rejects parent loops", async () => {
    const pages = pagesRepo(memoryStore());
    const a = await pages.create({ title: "A", slugs: { en: "a" } });
    const b = await pages.create({ title: "B", slugs: { en: "a/b" }, parentId: a.id });
    expect(await errCode(pages.updateMeta(a.id, { parentId: b.id }))).toBe("validation_failed");
  });

  it("saves drafts with optimistic concurrency", async () => {
    const pages = pagesRepo(memoryStore());
    const p = await pages.create({ title: "Home", slugs: { en: "" } });
    const saved = await pages.saveDraft(p.id, sampleDoc(), { baseVersion: p.version });
    expect(saved.version).toBe(p.version + 1);
    expect(await errCode(pages.saveDraft(p.id, sampleDoc(), { baseVersion: p.version }))).toBe("conflict");
    expect(await errCode(pages.saveDraft(p.id, { version: 2, blocks: [] } as never))).toBe("validation_failed");
  });

  it("publishes, validates against the registry, and records revisions", async () => {
    const c = clock();
    const pages = pagesRepo(memoryStore(), { now: c.now, registry: testRegistry });
    const p = await pages.create({ title: "Home", slugs: { en: "" } });
    await pages.saveDraft(p.id, sampleDoc());
    const live = await pages.publish(p.id, { actor: "usr_1" });
    expect(live.status).toBe("published");
    expect(live.dirty).toBe(false);
    expect(live.published?.blocks).toHaveLength(3);
    const bad = sampleDoc();
    bad.blocks.push({ id: "b_nav999", type: "navbar", v: 1, props: { brand: "x" } });
    await pages.saveDraft(p.id, bad);
    expect(await errCode(pages.publish(p.id))).toBe("validation_failed");
    const revs = await pages.revisions(p.id);
    expect(revs.filter((r) => r.kind === "publish")).toHaveLength(1);
    expect(revs.some((r) => r.kind === "autosave")).toBe(true);
  });

  it("caps autosave revisions and rate-limits them", async () => {
    const c = clock();
    const pages = pagesRepo(memoryStore(), { now: c.now, autosaveRevisions: 3, autosaveIntervalMs: 1000 });
    const p = await pages.create({ title: "Home", slugs: { en: "" } });
    for (let i = 0; i < 6; i++) {
      const doc = sampleDoc();
      doc.blocks[0]!.props = { title: `Version ${i}` };
      await pages.saveDraft(p.id, doc);
      c.tick(2000);
    }
    const quick = sampleDoc();
    quick.blocks[0]!.props = { title: "Quick" };
    await pages.saveDraft(p.id, quick);
    c.tick(10);
    quick.blocks[0]!.props = { title: "Quicker" };
    await pages.saveDraft(p.id, quick);
    expect((await pages.revisions(p.id)).filter((r) => r.kind === "autosave")).toHaveLength(3);
  });

  it("restores a revision into the draft", async () => {
    const pages = pagesRepo(memoryStore());
    const p = await pages.create({ title: "Home", slugs: { en: "" } });
    await pages.saveDraft(p.id, sampleDoc());
    await pages.publish(p.id);
    const [rev] = await pages.revisions(p.id);
    await pages.saveDraft(p.id, { version: 1, blocks: [] });
    const restored = await pages.restore(p.id, rev!.id);
    expect(restored.draft.blocks).toHaveLength(3);
    expect(restored.dirty).toBe(false);
    expect((await pages.revisions(p.id)).some((r) => r.kind === "restore")).toBe(true);
  });

  it("schedules a publish and promotes it once when due", async () => {
    const c = clock();
    const pages = pagesRepo(memoryStore(), { now: c.now });
    const p = await pages.create({ title: "Sale", slugs: { en: "sale" } });
    await pages.saveDraft(p.id, sampleDoc());
    expect(await errCode(pages.schedule(p.id, "2026-12-07T09:00:00Z"))).toBe("validation_failed");
    const s = await pages.schedule(p.id, "2026-12-08T09:00:00+03:00");
    expect(s.status).toBe("scheduled");
    expect(s.published).toBeNull();
    // later draft edits do not leak into the scheduled snapshot
    await pages.saveDraft(p.id, { version: 1, blocks: [] });
    expect(await pages.publishDue()).toEqual([]);
    c.tick(24 * 3600_000);
    const [a, b] = await Promise.all([pages.promoteIfDue(p.id), pages.promoteIfDue(p.id)]);
    expect(a?.status).toBe("published");
    expect(b?.status).toBe("published");
    const page = await pages.get(p.id);
    expect(page?.published?.blocks).toHaveLength(3);
    expect(page?.dirty).toBe(true);
    expect((await pages.revisions(p.id)).filter((r) => r.kind === "publish")).toHaveLength(1);
    expect(await pages.publishDue()).toEqual([]);
  });

  it("publishDue promotes every due page; unpublish and cancel work", async () => {
    const c = clock();
    const pages = pagesRepo(memoryStore(), { now: c.now });
    const a = await pages.create({ title: "A", slugs: { en: "a" } });
    const b = await pages.create({ title: "B", slugs: { en: "b" } });
    await pages.schedule(a.id, "2026-12-07T11:00:00Z");
    await pages.schedule(b.id, "2026-12-07T12:00:00Z");
    c.tick(90 * 60_000);
    expect(await pages.publishDue()).toEqual([a.id]);
    expect((await pages.cancelSchedule(b.id)).status).toBe("draft");
    c.tick(3600_000);
    expect(await pages.publishDue()).toEqual([]);
    expect((await pages.unpublish(a.id)).status).toBe("draft");
  });

  it("lists and searches", async () => {
    const pages = pagesRepo(memoryStore());
    await pages.create({ title: { en: "Opening hours", tr: "Çalışma saatleri" }, slugs: { en: "hours" } });
    await pages.create({ title: "Menu", slugs: { en: "menu" }, template: true });
    expect((await pages.list({ q: "çalışma" })).map((p) => p.slugs.en)).toEqual(["hours"]);
    expect((await pages.list({ template: true })).map((p) => p.slugs.en)).toEqual(["menu"]);
    expect("draft" in (await pages.list())[0]!).toBe(false);
  });
});
