import { describe, expect, it } from "vitest";
import { f, z } from "@vamos-ui/react/blocks/schema";
import { sampleDoc, testRegistry as registry } from "../../../test-fixtures";
import { localizeEdit } from "./localize";
import { applyHtmlTheme, htmlThemeAttrs } from "./theme";
import { collectIssues, issuesFromApi, nodeIdForPath } from "./issues";
import { fold, groupItems, insertItems } from "./inserter";
import { isoToLocal, isValidSlug, localToIso, pagePath, previewHref, titleIn, withTitle } from "./page-meta";
import { assetToImageRef, mediaAdapter, toKitAsset } from "./media";
import type { AdminClient } from "../../../api/client";

describe("localizeEdit", () => {
  const schema = z.object({ title: f.heading(), items: f.list(f.group({ q: f.text() })).optional(), count: z.number().optional() });

  it("is a no-op in the default locale", () => {
    const next = { title: "Yeni" };
    expect(localizeEdit(schema, { title: "Old" }, next, "en", "en")).toBe(next);
  });

  it("splits a changed plain value into a locale map", () => {
    expect(localizeEdit(schema, { title: "Fresh bread" }, { title: "Taze ekmek" }, "tr", "en")).toEqual({ title: { en: "Fresh bread", tr: "Taze ekmek" } });
  });

  it("handles nested list fields and leaves unchanged / non-localized ones alone", () => {
    const prev = { title: "Hi", items: [{ q: "One" }, { q: "Two" }], count: 1 };
    const next = { title: "Hi", items: [{ q: "One" }, { q: "İki" }], count: 2 };
    expect(localizeEdit(schema, prev, next, "tr", "en")).toEqual({ title: "Hi", items: [{ q: "One" }, { q: { en: "Two", tr: "İki" } }], count: 2 });
  });

  it("keeps existing locale maps as written by the form", () => {
    const next = { title: { en: "Hi", tr: "Selam" } };
    expect(localizeEdit(schema, { title: { en: "Hi" } }, next, "tr", "en")).toEqual(next);
  });
});

describe("htmlThemeAttrs", () => {
  it("maps the seven axes and leaves defaults off", () => {
    const a = htmlThemeAttrs({ mode: "dark", material: "glass", accent: "ocean", density: "compact", font: "editorial", radius: "default", scene: "none" });
    expect(a.className).toBe("dark");
    expect(a.attrs).toEqual({ "data-material": "glass", "data-accent": "ocean", "data-density": "compact", "data-font": "editorial", "data-radius": undefined, "data-scene": undefined });
    expect(a.style).toEqual({});
  });

  it("system mode follows the admin preference; custom accents set custom properties", () => {
    expect(htmlThemeAttrs({ mode: "system" }, true).className).toBe("dark");
    expect(htmlThemeAttrs({ mode: "light" }, true).className).toBe("");
    const c = htmlThemeAttrs({ accent: "oklch(0.62 0.15 160)", radius: "round", scene: "paper" });
    expect(c.attrs["data-accent"]).toBe("custom");
    expect(c.attrs["data-radius"]).toBe("round");
    expect(c.attrs["data-scene"]).toBe("paper");
    expect(c.style["--accent-base"]).toBe("oklch(0.62 0.15 160)");
  });

  it("applyHtmlTheme writes and clears attributes", () => {
    const el = { classList: { on: false, toggle(_c: string, v: boolean) { this.on = v; } }, attrs: new Map<string, string>(), props: new Map<string, string>() } as any;
    el.setAttribute = (k: string, v: string) => el.attrs.set(k, v);
    el.removeAttribute = (k: string) => el.attrs.delete(k);
    el.style = { setProperty: (k: string, v: string) => el.props.set(k, v), removeProperty: (k: string) => el.props.delete(k) };
    applyHtmlTheme(el, htmlThemeAttrs({ accent: "oklch(0.62 0.15 160)", scene: "ink", mode: "dark" }));
    expect(el.classList.on).toBe(true);
    expect(el.attrs.get("data-scene")).toBe("ink");
    expect(el.props.get("--accent-base")).toBe("oklch(0.62 0.15 160)");
    applyHtmlTheme(el, htmlThemeAttrs({ accent: "lime" }));
    expect(el.attrs.has("data-scene")).toBe(false);
    expect(el.props.size).toBe(0);
    expect(el.classList.on).toBe(false);
  });
});

describe("issues", () => {
  it("finds the node for a path", () => {
    const doc = sampleDoc();
    expect(nodeIdForPath(doc, "blocks.2.slots.items.0.slots.items.0.props.body")).toBe("b_text02");
    expect(nodeIdForPath(doc, "layout.header.0")).toBe("b_nav001");
    expect(nodeIdForPath(doc, "seo.title")).toBeUndefined();
  });

  it("merges validation errors (first) and lint advice", () => {
    const doc = sampleDoc();
    doc.blocks.push({ id: "b_bad001", type: "text-section", v: 1, props: { body: 42 } });
    doc.blocks.push({ id: "b_unk001", type: "mystery" });
    const issues = collectIssues(doc, registry);
    expect(issues[0]!.severity).toBe("error");
    expect(issues.some((i) => i.nodeId === "b_bad001" && i.source === "publish")).toBe(true);
    expect(issues.some((i) => i.nodeId === "b_unk001" && i.code === "unknown_type")).toBe(true);
    expect(new Set(issues.map((i) => i.key)).size).toBe(issues.length);
  });

  it("maps API publish issues to nodes", () => {
    const doc = sampleDoc();
    expect(issuesFromApi(doc, [{ path: "blocks.1.props.body", message: "Required" }])[0]).toMatchObject({ nodeId: "b_text01", severity: "error", source: "publish" });
    expect(issuesFromApi(doc, undefined)).toEqual([]);
  });
});

describe("inserter", () => {
  const items = insertItems(registry, sampleDoc(), (t) => `core:${t}`);

  it("lists registry blocks and core text; header blocks only when the page has a header", () => {
    expect(items.map((i) => i.type)).toContain("columns");
    expect(items.map((i) => i.type)).toContain("heading");
    expect(items.find((i) => i.type === "heading")!.title).toBe("core:heading");
    expect(items.map((i) => i.type)).toContain("navbar");
    expect(insertItems(registry, { version: 1, blocks: [] }, String).map((i) => i.type)).not.toContain("navbar");
  });

  it("groups in panel order, searches with folding, filters by context", () => {
    const groups = groupItems(items);
    expect(groups[0]!.category).toBe("layout");
    expect(groups[1]!.category).toBe("text");
    expect(groupItems(items, { query: "COLUMN" }).flatMap((g) => g.items.map((i) => i.type))).toEqual(["columns", "column"]);
    expect(groupItems(items, { query: "baslik" }).flatMap((g) => g.items.map((i) => i.type))).toEqual(["heading"]);
    expect(groupItems(items, { allow: (t) => t === "column" }).flatMap((g) => g.items.map((i) => i.type))).toEqual(["column"]);
    expect(groupItems(items, { query: "zzz" })).toEqual([]);
    expect(fold("İstanbul Işık")).toBe("istanbul isik");
  });
});

describe("page meta", () => {
  it("titles per locale", () => {
    expect(titleIn("About", "tr")).toBe("About");
    expect(titleIn({ en: "About", tr: "Hakkımızda" }, "tr")).toBe("Hakkımızda");
    expect(titleIn({ en: "About" }, "de", "en")).toBe("About");
    expect(withTitle("About", "tr", "Hakkımızda", ["en", "tr"])).toEqual({ en: "About", tr: "Hakkımızda" });
    expect(withTitle("About", "en", "About us", ["en"])).toBe("About us");
    expect(withTitle({ en: "About" }, "tr", "Hakkında", ["en", "tr"])).toEqual({ en: "About", tr: "Hakkında" });
  });

  it("paths and preview links", () => {
    const settings = { defaultLocale: "en", url: "https://example.com/" };
    expect(pagePath("", "en", settings)).toBe("/");
    expect(pagePath("about", "en", settings)).toBe("/about");
    expect(pagePath("hakkinda", "tr", settings)).toBe("/tr/hakkinda");
    expect(pagePath("", "tr", settings)).toBe("/tr");
    expect(previewHref("about", "en", settings, "a.b")).toBe("https://example.com/about?preview=a.b");
    expect(previewHref("about", "en", null, "t")).toBe("/about?preview=t");
  });

  it("slug check and schedule time conversion", () => {
    expect(isValidSlug("services/web-design")).toBe(true);
    expect(isValidSlug("")).toBe(true);
    expect(isValidSlug("Bad Slug")).toBe(false);
    const iso = localToIso("2027-03-04T09:30")!;
    expect(isoToLocal(iso)).toBe("2027-03-04T09:30");
    expect(localToIso("nope")).toBeNull();
    expect(isoToLocal(null)).toBeNull();
  });
});

describe("media adapter", () => {
  const asset = { id: "m_1", blobKey: "k", url: "/media/a.jpg", filename: "a.jpg", mime: "image/jpeg", size: 10, width: 800, height: 600, alt: { en: "A bakery", tr: "Bir fırın" }, sha256: "x", createdAt: "2026-12-01T00:00:00Z" };

  it("maps builder assets to kit assets", () => {
    expect(toKitAsset(asset, "tr")).toMatchObject({ id: "m_1", kind: "image", alt: "Bir fırın", width: 800 });
    expect(toKitAsset({ ...asset, mime: "application/pdf", alt: undefined }, "en")).toMatchObject({ kind: "document", alt: "" });
  });

  it("lists, uploads and updates through the client", async () => {
    const calls: unknown[] = [];
    const client = {
      media: {
        list: async (q: unknown) => (calls.push(["list", q]), { items: [asset], cursor: "c2" }),
        upload: async (_f: Blob, o: unknown) => (calls.push(["upload", o]), asset),
        update: async (id: string, p: unknown) => (calls.push(["update", id, p]), asset),
        get: async () => asset,
        remove: async (id: string) => void calls.push(["remove", id]),
      },
    } as unknown as AdminClient;
    const a = mediaAdapter(client, "en");
    const page = await a.list({ search: "bak", kind: "image", limit: 20 });
    expect(page).toMatchObject({ nextCursor: "c2", items: [{ id: "m_1" }] });
    const progress: number[] = [];
    await a.upload(new File(["x"], "x.png", { type: "image/png" }), { signal: new AbortController().signal, onProgress: (p) => progress.push(p.loaded), alt: "Cat" });
    expect(progress).toEqual([0, 1]);
    await a.update("m_1", { alt: "New" });
    await a.remove(["m_1", "m_2"]);
    expect(calls).toEqual([
      ["list", { q: "bak", type: "image", cursor: undefined, limit: 20 }],
      ["upload", { filename: "x.png", alt: "Cat" }],
      ["update", "m_1", { alt: "New" }],
      ["remove", "m_1"],
      ["remove", "m_2"],
    ]);
  });

  it("asset → ImageRef keeps per-use alt and needs dimensions", () => {
    expect(assetToImageRef({ id: "m_1", url: "/a.jpg", width: 10, height: 5, alt: "Lib alt" })).toEqual({ src: "/a.jpg", width: 10, height: 5, assetId: "m_1", alt: "Lib alt" });
    expect(assetToImageRef({ id: "m_1", url: "/a.jpg", width: 10, height: 5, alt: "" }, { alt: { en: "Mine" }, decorative: true })).toEqual({ src: "/a.jpg", width: 10, height: 5, assetId: "m_1", alt: { en: "Mine" }, decorative: true });
    expect(assetToImageRef({ id: "m_1", url: "/a.pdf", alt: "" })).toBeNull();
  });
});
