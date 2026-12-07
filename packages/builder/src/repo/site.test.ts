import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { BuilderError } from "../errors";
import { GLOBAL_SECTION_TYPE } from "../doc/ops";
import { auditLog, expandGlobalSections, libraryRepo, menusRepo, redirectsRepo, settingsRepo } from "./site";

const errCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuilderError) return e.code;
    throw e;
  }
  return "ok";
};

describe("settings", () => {
  it("saves with defaults, patches deeply and validates", async () => {
    const s = settingsRepo(memoryStore());
    expect(await s.get()).toBeNull();
    const saved = await s.save({ name: "Corner Bakery", locales: ["en", "tr"], defaultLocale: "en" });
    expect(saved.theme).toMatchObject({ material: "solid", radius: "default", scene: "none" });
    expect(saved.maintenance.enabled).toBe(false);
    const patched = await s.patch({ theme: { accent: "oklch(0.7 0.15 150)" }, maintenance: { enabled: true } });
    expect(patched.theme.accent).toBe("oklch(0.7 0.15 150)");
    expect(patched.theme.material).toBe("solid");
    expect(patched.maintenance.enabled).toBe(true);
    expect(await errCode(s.patch({ defaultLocale: "de" }))).toBe("validation_failed");
    expect(await errCode(s.patch({ theme: { accent: "#ff0000" } }))).toBe("validation_failed");
    expect(await errCode(s.patch({ analytics: { ga4: "UA-1234" } }))).toBe("validation_failed");
    expect(await errCode(s.patch({ consent: { scripts: [{ id: "x", category: "analytics", src: "http://insecure.example/x.js" }] } }))).toBe("validation_failed");
    expect(await errCode(s.save({ name: "x", locales: ["en"], defaultLocale: "en" }, { baseVersion: 1 }))).toBe("conflict");
  });
});

describe("library", () => {
  it("instantiates copies with fresh ids and linked references", async () => {
    const lib = libraryRepo(memoryStore());
    const item = await lib.create({ kind: "section", name: "Opening hours", global: true, blocks: [{ id: "b_hours1", type: "text-section", v: 1, props: { body: "Mon–Sat 7–19" } }] });
    const [copy] = await lib.instantiate(item.id, "copy");
    expect(copy?.id).not.toBe("b_hours1");
    expect(copy?.props).toEqual({ body: "Mon–Sat 7–19" });
    const [ref] = await lib.instantiate(item.id, "linked");
    expect(ref).toMatchObject({ type: GLOBAL_SECTION_TYPE, props: { ref: item.id } });
    const local = await lib.create({ kind: "section", name: "Local", blocks: [{ id: "b_local1", type: "text-section", props: { body: "x" } }] });
    expect(await errCode(lib.instantiate(local.id, "linked"))).toBe("bad_request");
    expect(await errCode(lib.create({ kind: "section", name: "Nested", blocks: [{ id: "b_nest01", type: GLOBAL_SECTION_TYPE, props: { ref: item.id } }] }))).toBe("validation_failed");
  });

  it("expands linked sections with unique ids and shows later edits", async () => {
    const lib = libraryRepo(memoryStore());
    const item = await lib.create({ kind: "section", name: "Hours", global: true, blocks: [{ id: "b_hours1", type: "text-section", props: { body: "v1" } }] });
    const doc = {
      version: 1 as const,
      blocks: [
        { id: "b_ref001", type: GLOBAL_SECTION_TYPE, props: { ref: item.id } },
        { id: "b_ref002", type: GLOBAL_SECTION_TYPE, props: { ref: item.id } },
        { id: "b_ref003", type: GLOBAL_SECTION_TYPE, props: { ref: "missing" } },
      ],
    };
    await lib.update(item.id, { blocks: [{ id: "b_hours1", type: "text-section", props: { body: "v2" } }] });
    const out = await expandGlobalSections(doc, lib.get);
    expect(out.blocks.map((b) => b.id)).toEqual(["b_ref001-b_hours1", "b_ref002-b_hours1"]);
    expect(out.blocks[0]?.props).toEqual({ body: "v2" });
  });
});

describe("menus", () => {
  it("validates hrefs, link targets and depth", async () => {
    const menus = menusRepo(memoryStore());
    const m = await menus.create({ name: "Main", location: "header", items: { en: [{ id: "i1", label: "About", pageId: "pg_1" }, { id: "i2", label: "Call", href: "tel:+900000000000" }] } });
    expect((await menus.byLocation("header"))?.id).toBe(m.id);
    expect(await errCode(menus.create({ name: "Bad", items: { en: [{ id: "i1", label: "x", href: "javascript:alert(1)" }] } }))).toBe("validation_failed");
    expect(await errCode(menus.create({ name: "Bad", items: { en: [{ id: "i1", label: "x" }] } }))).toBe("validation_failed");
    const deep = { id: "d", label: "d", href: "/d" };
    const nest = (n: number): typeof deep & { children?: unknown[] } => (n === 0 ? deep : { ...deep, children: [nest(n - 1)] });
    expect(await errCode(menus.create({ name: "Deep", items: { en: [nest(3) as never] } }))).toBe("validation_failed");
    expect(await errCode(menus.create({ name: "Ok", items: { en: [nest(2) as never] } }))).toBe("ok");
  });
});

describe("redirects", () => {
  it("normalizes, matches and refuses loops", async () => {
    const r = redirectsRepo(memoryStore());
    const a = await r.upsert({ from: "/Old-Page/", to: "/new-page" });
    expect(a.status).toBe(301);
    expect((await r.match("/old-page?utm=x"))?.to).toBe("/new-page");
    await r.upsert({ from: "/new-page", to: "/newer" });
    expect(await errCode(r.upsert({ from: "/newer", to: "/old-page" }))).toBe("validation_failed");
    expect(await errCode(r.upsert({ from: "/x", to: "/x/" }))).toBe("validation_failed");
    expect(await errCode(r.upsert({ from: "/x", to: "javascript:alert(1)" }))).toBe("validation_failed");
    expect(await r.remove(a.id)).toBe(true);
    expect(await r.match("/old-page")).toBeNull();
  });
});

describe("audit", () => {
  it("lists newest first with filters", async () => {
    let t = Date.parse("2026-12-07T10:00:00Z");
    const log = auditLog(memoryStore(), { now: () => new Date((t += 1000)) });
    await log.record({ action: "page.publish", actor: { id: "u1", email: "a@example.com" } });
    await log.record({ action: "user.login", actor: { id: "u2", email: "b@example.com" } });
    const all = await log.list();
    expect(all.items.map((e) => e.action)).toEqual(["user.login", "page.publish"]);
    expect((await log.list({ action: "page." })).items).toHaveLength(1);
    expect((await log.list({ actorId: "u2" })).items[0]?.action).toBe("user.login");
  });
});
