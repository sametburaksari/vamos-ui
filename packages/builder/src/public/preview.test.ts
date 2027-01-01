import { describe, expect, it } from "vitest";
import { createPreviewToken, verifyPreviewToken } from "./preview";
import { mediaHandler } from "./media-handler";
import { memoryBlobs } from "../media/blobs";

const SECRET = "0123456789abcdef0123456789abcdef";

describe("preview tokens", () => {
  it("verifies authentic, unexpired tokens only", async () => {
    const now = new Date("2026-12-07T10:00:00Z");
    const t = await createPreviewToken(SECRET, "pg_123", { ttlSeconds: 60, now });
    expect(await verifyPreviewToken(SECRET, t, { now })).toBe("pg_123");
    expect(await verifyPreviewToken(SECRET, t, { now: new Date(now.getTime() + 61_000) })).toBeNull();
    expect(await verifyPreviewToken("another-secret-another-secret-00", t, { now })).toBeNull();
    const [payload, sig] = t.split(".");
    const forged = btoa(JSON.stringify({ p: "pg_999", e: 9_999_999_999 })).replace(/=+$/, "");
    expect(await verifyPreviewToken(SECRET, `${forged}.${sig}`, { now })).toBeNull();
    expect(await verifyPreviewToken(SECRET, `${payload}`, { now })).toBeNull();
    expect(await verifyPreviewToken(SECRET, null)).toBeNull();
    await expect(createPreviewToken("short", "pg_1")).rejects.toThrow(/32/);
  });
});

describe("mediaHandler", () => {
  it("serves stored blobs with safe headers and 404s the rest", async () => {
    const blobs = memoryBlobs();
    await blobs.put("2026/12/logo.svg", new TextEncoder().encode("<svg/>"), { contentType: "image/svg+xml" });
    const h = mediaHandler(blobs);
    const ok = await h(new Request("https://x.example/media/2026/12/logo.svg"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-security-policy")).toContain("sandbox");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await h(new Request("https://x.example/media/2026/12/logo.svg", { method: "HEAD" }))).status).toBe(200);
    expect((await h(new Request("https://x.example/media/..%2F..%2Fetc%2Fpasswd"))).status).toBe(404);
    expect((await h(new Request("https://x.example/media/missing.png"))).status).toBe(404);
    expect((await h(new Request("https://x.example/media/2026/12/logo.svg", { method: "POST" }))).status).toBe(404);
  });
});
