import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { settingsRepo } from "../repo/site";
import { createPreviewToken } from "./preview";
import { resolvePage } from "./site";
import { maintenanceGate, maintenanceResponse, MAINTENANCE_RETRY_AFTER } from "./maintenance";

const SECRET = "0123456789abcdef0123456789abcdef";
const now = new Date("2026-12-07T10:00:00Z");

async function site(enabled: boolean) {
  const store = memoryStore();
  await settingsRepo(store).save({ name: "Corner Bakery", locales: ["en"], defaultLocale: "en", maintenance: { enabled } });
  return store;
}

describe("maintenanceGate", () => {
  it("is off when maintenance is off or the site is not set up", async () => {
    expect(await maintenanceGate(memoryStore(), "https://x.test/")).toEqual({ active: false });
    expect(await maintenanceGate(await site(false), "https://x.test/about")).toEqual({ active: false });
  });

  it("blocks public pages; admin, /_next, exempt paths, editors and valid previews pass", async () => {
    const store = await site(true);
    const gate = await maintenanceGate(store, new Request("https://x.test/about"));
    expect(gate).toMatchObject({ active: true, retryAfter: MAINTENANCE_RETRY_AFTER });
    expect(await maintenanceGate(store, "https://x.test/shop/linen-shirt", { retryAfter: 600 })).toMatchObject({ active: true, retryAfter: 600 });

    for (const p of ["/admin", "/admin/pages", "/admin/api/session", "/_next/static/x.js"]) expect((await maintenanceGate(store, `https://x.test${p}`)).active).toBe(false);
    expect((await maintenanceGate(store, "https://x.test/administrator")).active).toBe(true);
    expect((await maintenanceGate(store, "https://x.test/cms/pages", { adminPath: "/cms" })).active).toBe(false);
    expect((await maintenanceGate(store, "https://x.test/api/checkout/callback", { exempt: (p) => p.startsWith("/api/") })).active).toBe(false);
    expect((await maintenanceGate(store, "https://x.test/about", { isEditor: async () => true })).active).toBe(false);
    expect((await maintenanceGate(store, "https://x.test/about", { isEditor: () => false })).active).toBe(true);

    const token = await createPreviewToken(SECRET, "pg_1", { now });
    expect((await maintenanceGate(store, `https://x.test/about?preview=${token}`, { previewSecret: SECRET, now })).active).toBe(false);
    expect((await maintenanceGate(store, `https://x.test/about?preview=${token}x`, { previewSecret: SECRET, now })).active).toBe(true);
    expect((await maintenanceGate(store, `https://x.test/about?preview=${token}`, { now })).active).toBe(true);
  });

  it("resolvePage reports the retry delay with a maintenance result", async () => {
    const store = await site(true);
    expect(await resolvePage(store, "/about", "en")).toMatchObject({ kind: "maintenance", status: 503, retryAfter: MAINTENANCE_RETRY_AFTER });
    expect(await resolvePage(store, "/about", "en", { retryAfter: 120 })).toMatchObject({ retryAfter: 120 });
  });
});

describe("maintenanceResponse", () => {
  it("answers 503 with Retry-After and no-store", async () => {
    const r = maintenanceResponse("<h1>Back soon</h1>", 1800);
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("1800");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
    expect(await r.text()).toBe("<h1>Back soon</h1>");
  });

  it("wraps a rendered page response, keeping its type and dropping stale length/encoding", async () => {
    const page = new Response("<html>maintenance</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8", "content-length": "999", "content-encoding": "gzip", "x-extra": "1" } });
    const r = maintenanceResponse(page);
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe(String(MAINTENANCE_RETRY_AFTER));
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
    expect(r.headers.get("x-extra")).toBe("1");
    expect(r.headers.get("content-length")).toBeNull();
    expect(r.headers.get("content-encoding")).toBeNull();
    expect(await r.text()).toBe("<html>maintenance</html>");
  });
});
