// End-to-end: the admin API with memoryStore() and real Request objects, driven through the typed
// client (a cookie-jar fetch), then the public helpers reading what the API wrote.
import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { sampleDoc, testRegistry } from "../test-fixtures";
import { memoryBlobs } from "../media/blobs";
import { createAdminApi, type AdminExtension } from "./admin-api";
import { AdminApiError, createAdminClient } from "./client";
import { resolvePage, sitemapXml, robotsTxt, llmsTxt } from "../public/site";
import { mediaHandler } from "../public/media-handler";
import type { MailMessage } from "../auth/auth";

const ORIGIN = "https://bakery.example";
const BASE = `${ORIGIN}/admin/api`;
const SECRET = "preview-secret-preview-secret-0123456789";

function pngBytes(w: number, h: number): Uint8Array {
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be(13), 0x49, 0x48, 0x44, 0x52, ...be(w), ...be(h), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
}

function setup(extra: { extensions?: AdminExtension[] } = {}) {
  let t = Date.parse("2026-12-07T10:00:00Z");
  const now = () => new Date(t);
  const store = memoryStore();
  const blobs = memoryBlobs("/media");
  const mail: MailMessage[] = [];
  const errors: unknown[] = [];
  const api = createAdminApi({
    store,
    blobs,
    registry: testRegistry,
    mailer: { send: async (m) => void mail.push(m) },
    previewSecret: SECRET,
    auth: { iterations: 1000, throttle: { maxFailures: 5 } },
    trustProxy: true,
    now,
    onError: (e) => errors.push(e),
    ...extra,
  });
  /** A browser-like client: cookie jar, same-origin fetch metadata, fixed IP. */
  const browser = (ip = "203.0.113.10") => {
    const jar = new Map<string, string>();
    const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("x-real-ip", ip);
      if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
      const res = await api(new Request(input, { ...init, headers }));
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const [k, v] = pair!.split("=");
        if (/Max-Age=0/.test(c)) jar.delete(k!);
        else jar.set(k!, v!);
      }
      return res;
    }) as typeof fetch;
    return { client: createAdminClient(BASE, fetchImpl), jar };
  };
  return { api, store, blobs, mail, errors, browser, tick: (ms: number) => void (t += ms), now };
}

const fail = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AdminApiError) return { status: e.status, code: e.code, issues: e.issues };
    throw e;
  }
  return { status: 200, code: "ok" };
};

const tokenFrom = (text: string) => /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "";

describe("admin API end to end", () => {
  it("setup → login → create page → edit draft → publish → resolvePage returns it", async () => {
    const env = setup();
    const { client, jar } = env.browser();
    expect((await client.session()).setupRequired).toBe(true);

    const { user } = await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery", locale: "en", locales: ["en", "tr"] });
    expect(user.role).toBe("owner");
    expect([...jar.keys()]).toEqual(["__Host-vamos_admin"]);
    const session = await client.session();
    expect(session.setupRequired).toBe(false);
    expect(session.user?.email).toBe("owner@bakery.example");
    expect(session.nav.map((n) => n.id)).toContain("pages");
    expect(session.nav.find((n) => n.id === "pages")?.label).toEqual({ en: "Pages", tr: "Sayfalar" });
    expect((await client.site.get()).locales).toEqual(["en", "tr"]);
    expect(await fail(client.setup({ email: "x@bakery.example", name: "X", password: "another long one", siteName: "Y" }))).toMatchObject({ status: 409, code: "setup_done" });

    // A fresh browser logs in.
    const { client: second } = env.browser();
    await second.login("OWNER@bakery.example", "correct horse battery");
    const page = await second.pages.create({ title: { en: "Home", tr: "Ana sayfa" }, slugs: { en: "", tr: "" } });
    expect(page.status).toBe("draft");
    const drafted = await second.pages.saveDraft(page.id, sampleDoc(), { baseVersion: page.version });
    expect(await fail(second.pages.saveDraft(page.id, sampleDoc(), { baseVersion: page.version }))).toMatchObject({ status: 409, code: "conflict" });
    expect((await resolvePage(env.store, "/", "en", { now: env.now() })).kind).toBe("not_found");

    const live = await second.pages.publish(page.id, drafted.version);
    expect(live.status).toBe("published");
    const r = await resolvePage(env.store, "/", "tr", { now: env.now() });
    expect(r.kind).toBe("page");
    if (r.kind === "page") {
      expect(r.doc.blocks.map((b) => b.id)).toEqual(["b_hero01", "b_text01", "b_cols01"]);
      expect(r.doc.layout?.header?.[0]?.id).toBe("b_nav001");
      expect(r.preview).toBe(false);
    }
    const revisions = await second.pages.revisions(page.id);
    expect(revisions.some((x) => x.kind === "publish")).toBe(true);

    const audit = await client.audit.list();
    expect(audit.items.map((a) => a.action)).toEqual(expect.arrayContaining(["user.setup", "user.login", "page.create", "page.publish"]));
    expect(env.errors).toEqual([]);
  });

  it("validates bodies and returns the error shape", async () => {
    const env = setup();
    const { client } = env.browser();
    await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    const bad = await fail(client.pages.create({ title: "", slugs: { en: "Bad Slug" } }));
    expect(bad).toMatchObject({ status: 400, code: "validation_failed" });
    expect(bad.issues?.map((i) => i.path)).toEqual(expect.arrayContaining(["title", "slugs.en"]));
    const p = await client.pages.create({ title: "About", slugs: { en: "about" } });
    expect(await fail(client.pages.create({ title: "About 2", slugs: { en: "about" } }))).toMatchObject({ status: 409, code: "slug_taken" });
    // invalid registry content blocks publishing
    await client.pages.saveDraft(p.id, { version: 1, blocks: [{ id: "b_nav999", type: "navbar", v: 1, props: { brand: "x" } }] });
    expect(await fail(client.pages.publish(p.id))).toMatchObject({ status: 400, code: "validation_failed" });
    expect((await client.validate({ version: 1, blocks: [{ id: "b_x00001", type: "mystery" }] })).ok).toBe(false);

    const raw = await env.api(new Request(`${BASE}/nope`));
    expect(raw.status).toBe(404);
    expect(await raw.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
    expect((await env.api(new Request(`${BASE}/session`, { method: "DELETE", headers: { "x-vamos-csrf": "1" } }))).status).toBe(405);
    expect(raw.headers.get("cache-control")).toBe("no-store");
  });

  it("denies by permission and authentication", async () => {
    const env = setup();
    const { client: owner } = env.browser();
    await owner.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    await owner.users.invite({ email: "viewer@bakery.example", name: "Arda", role: "viewer" });
    expect(env.mail[0]?.text).toContain("https://bakery.example/admin/invite?token=");

    const { client: viewer } = env.browser();
    await viewer.acceptInvite(tokenFrom(env.mail[0]!.text), "maple syrup pancakes");
    expect((await viewer.session()).user?.role).toBe("viewer");
    expect(await viewer.pages.list()).toEqual([]);
    expect(await fail(viewer.pages.create({ title: "X", slugs: { en: "x" } }))).toMatchObject({ status: 403, code: "forbidden" });
    expect(await fail(viewer.users.list())).toMatchObject({ status: 403, code: "forbidden" });
    expect(await fail(viewer.site.update({ name: "Hijacked" }))).toMatchObject({ status: 403 });
    expect((await viewer.session()).nav.map((n) => n.id)).not.toContain("users");

    const { client: anon } = env.browser();
    expect(await fail(anon.pages.list())).toMatchObject({ status: 401, code: "unauthorized" });
    expect((await anon.session()).user).toBeNull();

    // editors cannot invite; owners cannot be removed by admins
    await owner.users.invite({ email: "admin@bakery.example", name: "Selin", role: "admin" });
    const { client: admin } = env.browser();
    await admin.acceptInvite(tokenFrom(env.mail[1]!.text), "blue river stones");
    const ownerId = (await owner.session()).user!.id;
    expect(await fail(admin.users.remove(ownerId))).toMatchObject({ status: 403 });
    expect(await fail(admin.users.invite({ email: "o2@bakery.example", name: "O", role: "owner" }))).toMatchObject({ status: 403 });

    // logout clears the cookie and ends the session
    await viewer.logout();
    expect(await fail(viewer.pages.list())).toMatchObject({ status: 401 });
  });

  it("rejects cross-site and header-less writes (CSRF)", async () => {
    const env = setup();
    const { client, jar } = env.browser();
    await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const body = JSON.stringify({ title: "Evil", slugs: { en: "evil" } });
    const noHeader = await env.api(new Request(`${BASE}/pages`, { method: "POST", body, headers: { cookie, "content-type": "application/json", origin: ORIGIN } }));
    expect(noHeader.status).toBe(403);
    expect((await noHeader.json()).error.code).toBe("csrf");
    const crossOrigin = await env.api(new Request(`${BASE}/pages`, { method: "POST", body, headers: { cookie, "content-type": "application/json", origin: "https://evil.example", "x-vamos-csrf": "1" } }));
    expect(crossOrigin.status).toBe(403);
    const crossSite = await env.api(new Request(`${BASE}/pages`, { method: "POST", body, headers: { cookie, "content-type": "application/json", "sec-fetch-site": "cross-site", "x-vamos-csrf": "1" } }));
    expect(crossSite.status).toBe(403);
    const formPost = await env.api(new Request(`${BASE}/pages`, { method: "POST", body: "title=x", headers: { cookie, "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, "x-vamos-csrf": "1" } }));
    expect(formPost.status).toBe(415);
    expect(await client.pages.list()).toEqual([]);
  });

  it("throttles repeated failed logins", async () => {
    const env = setup();
    const { client } = env.browser();
    await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    const { client: attacker } = env.browser("198.51.100.7");
    for (let i = 0; i < 5; i++) expect(await fail(attacker.login("owner@bakery.example", `guess number ${i}`))).toMatchObject({ status: 401, code: "unauthorized" });
    expect(await fail(attacker.login("owner@bakery.example", "correct horse battery"))).toMatchObject({ status: 429, code: "rate_limited" });
    const raw = await env.api(new Request(`${BASE}/login`, { method: "POST", body: JSON.stringify({ email: "owner@bakery.example", password: "x" }), headers: { "content-type": "application/json", "x-vamos-csrf": "1", "x-real-ip": "198.51.100.7" } }));
    expect(raw.status).toBe(429);
    expect(Number(raw.headers.get("retry-after"))).toBeGreaterThan(0);
    // the owner on another IP is not affected
    const { client: elsewhere } = env.browser("203.0.113.99");
    expect(await fail(elsewhere.login("owner@bakery.example", "correct horse battery"))).toMatchObject({ code: "ok" });
    env.tick(16 * 60_000);
    expect(await fail(attacker.login("owner@bakery.example", "correct horse battery"))).toMatchObject({ code: "ok" });
    expect((await client.audit.list({ action: "user.login_" })).items.length).toBeGreaterThanOrEqual(6);
  });

  it("uploads media, serves it and builds pages that reference it", async () => {
    const env = setup();
    const { client } = env.browser();
    await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    const asset = await client.media.upload(new Blob([pngBytes(1200, 800) as BlobPart], { type: "image/jpeg" }), { filename: "Shop front.png", alt: "Shop front at dawn" });
    expect(asset).toMatchObject({ mime: "image/png", width: 1200, height: 800, alt: "Shop front at dawn" });
    const served = await mediaHandler(env.blobs)(new Request(`${ORIGIN}${asset.url}`));
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(await fail(client.media.upload(new Blob(["<svg xmlns='http://www.w3.org/2000/svg'/>"]), { filename: "x.svg" }))).toMatchObject({ status: 415 });
    expect((await client.media.list()).items).toHaveLength(1);
    await client.media.remove(asset.id);
    expect((await mediaHandler(env.blobs)(new Request(`${ORIGIN}${asset.url}`))).status).toBe(404);
  });

  it("serves draft previews, scheduled publishes and maintenance mode", async () => {
    const env = setup();
    const { client } = env.browser();
    await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    const p = await client.pages.create({ title: "Winter menu", slugs: { en: "winter" } });
    await client.pages.saveDraft(p.id, sampleDoc());
    const { token } = await client.pages.previewToken(p.id);
    expect((await resolvePage(env.store, "/winter", "en", { now: env.now() })).kind).toBe("not_found");
    const preview = await resolvePage(env.store, "/winter", "en", { now: env.now(), preview: { token, secret: SECRET } });
    expect(preview).toMatchObject({ kind: "page", preview: true });
    expect((await resolvePage(env.store, "/winter", "en", { now: env.now(), preview: { token: token + "x", secret: SECRET } })).kind).toBe("not_found");

    await client.pages.schedule(p.id, "2026-12-08T07:00:00+03:00");
    expect((await resolvePage(env.store, "/winter", "en", { now: env.now() })).kind).toBe("not_found");
    env.tick(24 * 3600_000);
    const due = await resolvePage(env.store, "/winter", "en", { now: env.now() });
    expect(due).toMatchObject({ kind: "page", page: { status: "published" } });

    await client.redirects.save({ from: "/winter-menu", to: "/winter" });
    expect(await resolvePage(env.store, "/Winter-Menu/", "en", { now: env.now() })).toEqual({ kind: "redirect", status: 301, location: "/winter" });
    expect((await resolvePage(env.store, "/winter", "de", { now: env.now() })).kind).toBe("not_found");

    await client.site.update({ maintenance: { enabled: true, message: { en: "Back at noon", tr: "Öğlen dönüyoruz" } } });
    expect(await resolvePage(env.store, "/winter", "tr", { now: env.now() })).toMatchObject({ kind: "maintenance", status: 503, message: "Öğlen dönüyoruz" });
    expect((await resolvePage(env.store, "/winter", "en", { now: env.now(), bypassMaintenance: true })).kind).toBe("page");
  });

  it("mounts extensions with routes, nav items and permissions", async () => {
    const orders: AdminExtension = {
      id: "commerce",
      permissions: [{ id: "commerce.orders.read", roles: ["shop_manager"] }],
      nav: [{ id: "orders", label: { en: "Orders", tr: "Siparişler" }, href: "/admin/orders", permission: "commerce.orders.read", order: 25 }],
      routes: [{ method: "GET", path: "/orders/:id", access: "commerce.orders.read", handler: (c) => ({ id: c.params.id, by: c.user?.role }) }],
    };
    const env = setup({ extensions: [orders] });
    const { client: owner } = env.browser();
    await owner.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery" });
    expect(await owner.request("GET", "/commerce/orders/ord_1")).toEqual({ id: "ord_1", by: "owner" });
    expect((await owner.session()).nav.map((n) => n.id)).toEqual(expect.arrayContaining(["commerce.orders"]));
    await owner.users.invite({ email: "shop@bakery.example", name: "Mert", role: "shop_manager" });
    await owner.users.invite({ email: "ed@bakery.example", name: "Ece", role: "editor" });
    const { client: shop } = env.browser();
    await shop.acceptInvite(tokenFrom(env.mail[0]!.text), "maple syrup pancakes");
    const { client: editor } = env.browser();
    await editor.acceptInvite(tokenFrom(env.mail[1]!.text), "blue river stones");
    expect(await shop.request("GET", "/commerce/orders/ord_2")).toMatchObject({ by: "shop_manager" });
    expect(await fail(editor.request("GET", "/commerce/orders/ord_2"))).toMatchObject({ status: 403 });
    expect((await editor.session()).nav.map((n) => n.id)).not.toContain("commerce.orders");
    expect(() => createAdminApi({ store: memoryStore(), extensions: [{ id: "pages" }] })).toThrow(/extension id/);
  });

  it("feeds sitemap.xml, robots.txt and llms.txt from published pages", async () => {
    const env = setup();
    const { client } = env.browser();
    await client.setup({ email: "owner@bakery.example", name: "Deniz Kaya", password: "correct horse battery", siteName: "Corner Bakery", locale: "en", locales: ["en", "tr"] });
    await client.site.update({ url: "https://bakery.example", tagline: { en: "Bread & pastries since 1998", tr: "1998'den beri ekmek" } });
    const home = await client.pages.create({ title: { en: "Home", tr: "Ana sayfa" }, slugs: { en: "", tr: "" } });
    await client.pages.saveDraft(home.id, { ...sampleDoc(), seo: { description: { en: "Fresh bread every morning.", tr: "Her sabah taze ekmek." } } });
    await client.pages.publish(home.id);
    const about = await client.pages.create({ title: "About", slugs: { en: "about" } });
    await client.pages.publish(about.id);
    const hidden = await client.pages.create({ title: "Thanks", slugs: { en: "thanks" } });
    await client.pages.saveDraft(hidden.id, { version: 1, blocks: [], seo: { noindex: true } });
    await client.pages.publish(hidden.id);
    await client.pages.create({ title: "Draft", slugs: { en: "draft" } });

    const xml = await sitemapXml(env.store);
    expect(xml).toContain("<loc>https://bakery.example/</loc>");
    expect(xml).toContain("<loc>https://bakery.example/tr</loc>");
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="tr" href="https://bakery.example/tr"/>');
    expect(xml).toContain("<loc>https://bakery.example/about</loc>");
    expect(xml).not.toContain("thanks");
    expect(xml).not.toContain("draft");

    expect(await robotsTxt(env.store)).toBe("User-agent: *\nDisallow: /admin/\n\nSitemap: https://bakery.example/sitemap.xml\n");
    const llms = await llmsTxt(env.store, { locale: "tr" });
    expect(llms).toContain("# Corner Bakery");
    expect(llms).toContain("> 1998'den beri ekmek");
    expect(llms).toContain("- [Ana sayfa](https://bakery.example/tr): Her sabah taze ekmek.");

    await client.site.update({ seo: { noindex: true } });
    expect(await robotsTxt(env.store)).toBe("User-agent: *\nDisallow: /\n");
    expect(await sitemapXml(env.store)).not.toContain("<url>");
  });
});
