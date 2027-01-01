import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryStore } from "@vamos-ui/react/data";
import { BuilderError } from "../errors";
import { imageSize, sniffType } from "./sniff";
import { sanitizeSvg, slugify, validateUpload } from "./upload";
import { memoryBlobs } from "./blobs";
import { fsBlobs } from "./fs-blobs";
import { mediaRepo, toImageRef } from "./media";

// ---- tiny byte fixtures --------------------------------------------------------------------
const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? Array.from(p, (c) => c.charCodeAt(0)) : p)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const box = (type: string, payload: number[]) => [...be32(8 + payload.length), ...Array.from(type, (c) => c.charCodeAt(0)), ...payload];

export const fixtures = {
  png: (w: number, h: number) => bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(w), be32(h), [8, 6, 0, 0, 0], [0, 0, 0, 0]),
  gif: (w: number, h: number) => bytes("GIF89a", le16(w), le16(h), [0, 0, 0]),
  jpeg: (w: number, h: number) =>
    bytes([0xff, 0xd8], [0xff, 0xe0], [0, 16], "JFIF", [0, 1, 1, 0, 0, 1, 0, 1, 0, 0], [0xff, 0xff, 0xdb], [0, 4, 0, 0], [0xff, 0xc2], [0, 17, 8], [h >> 8, h & 255], [w >> 8, w & 255], [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], [0xff, 0xd9]),
  webpVp8: (w: number, h: number) => bytes("RIFF", le32(22), "WEBP", "VP8 ", le32(10), [0x10, 0x02, 0x00], [0x9d, 0x01, 0x2a], le16(w), le16(h)),
  webpVp8l: (w: number, h: number) => bytes("RIFF", le32(13), "WEBP", "VP8L", le32(5), [0x2f], le32(((w - 1) | ((h - 1) << 14)) >>> 0)),
  webpVp8x: (w: number, h: number) => bytes("RIFF", le32(18), "WEBP", "VP8X", le32(10), [0x10, 0, 0, 0], le24(w - 1), le24(h - 1)),
  avif: (w: number, h: number) =>
    new Uint8Array([
      ...box("ftyp", [...Array.from("avif", (c) => c.charCodeAt(0)), 0, 0, 0, 0, ...Array.from("mif1", (c) => c.charCodeAt(0))]),
      ...box("meta", [0, 0, 0, 0, ...box("hdlr", [0, 0, 0, 0, 0, 0, 0, 0, ...Array.from("pict", (c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...box("iprp", box("ipco", [...box("ispe", [0, 0, 0, 0, ...be32(64), ...be32(64)]), ...box("ispe", [0, 0, 0, 0, ...be32(w), ...be32(h)])]))]),
    ]),
};

describe("sniff", () => {
  it.each([
    ["png", "image/png", fixtures.png(1200, 800)],
    ["gif", "image/gif", fixtures.gif(320, 240)],
    ["jpeg (progressive SOF2 after DQT)", "image/jpeg", fixtures.jpeg(1600, 900)],
    ["webp VP8", "image/webp", fixtures.webpVp8(640, 480)],
    ["webp VP8L", "image/webp", fixtures.webpVp8l(1000, 750)],
    ["webp VP8X", "image/webp", fixtures.webpVp8x(4000, 3000)],
    ["avif (largest ispe)", "image/avif", fixtures.avif(2048, 1365)],
  ])("%s", (_name, type, data) => {
    expect(sniffType(data)).toBe(type);
    const d = imageSize(data);
    expect(d).not.toBeNull();
  });

  it("reads exact dimensions", () => {
    expect(imageSize(fixtures.png(1200, 800))).toEqual({ width: 1200, height: 800 });
    expect(imageSize(fixtures.gif(320, 240))).toEqual({ width: 320, height: 240 });
    expect(imageSize(fixtures.jpeg(1600, 900))).toEqual({ width: 1600, height: 900 });
    expect(imageSize(fixtures.webpVp8(640, 480))).toEqual({ width: 640, height: 480 });
    expect(imageSize(fixtures.webpVp8l(1000, 750))).toEqual({ width: 1000, height: 750 });
    expect(imageSize(fixtures.webpVp8x(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(imageSize(fixtures.avif(2048, 1365))).toEqual({ width: 2048, height: 1365 });
  });

  it("detects pdf and svg, rejects unknown and truncated data", () => {
    expect(sniffType(bytes("%PDF-1.7\n"))).toBe("application/pdf");
    expect(sniffType(bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe("image/svg+xml");
    expect(sniffType(bytes("MZ\x90\x00"))).toBeNull();
    expect(imageSize(fixtures.png(10, 10).subarray(0, 20))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull();
  });
});

describe("validateUpload", () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return (e as BuilderError).code;
    }
    return "ok";
  };

  it("uses magic bytes, not the file name", () => {
    const v = validateUpload({ bytes: fixtures.png(10, 20), filename: "Çalışma Saatleri.jpg" });
    expect(v).toMatchObject({ mime: "image/png", ext: "png", width: 10, height: 20, name: "calisma-saatleri" });
    expect(code(() => validateUpload({ bytes: bytes("MZ\x90\x00 not an image"), filename: "photo.png" }))).toBe("unsupported_media_type");
  });

  it("enforces size, pixel and type limits", () => {
    expect(code(() => validateUpload({ bytes: fixtures.png(10, 10), filename: "a.png" }, { maxBytes: 10 }))).toBe("payload_too_large");
    expect(code(() => validateUpload({ bytes: fixtures.png(20000, 20000), filename: "a.png" }))).toBe("payload_too_large");
    expect(code(() => validateUpload({ bytes: bytes("%PDF-1.4"), filename: "a.pdf" }, { allow: ["image/png"] }))).toBe("unsupported_media_type");
    expect(code(() => validateUpload({ bytes: new Uint8Array(), filename: "a.png" }))).toBe("bad_request");
  });

  it("rejects SVG unless enabled, then sanitizes it", () => {
    const evil = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><rect width="1" height="1"/></a><foreignObject><div>x</div></foreignObject><use href="#ok"/><use xlink:href="https://evil.example/x.svg#a"/><path d="M0 0h24v24H0z" fill="url(#g)" style="fill:url(https://evil.example/)"/><style>@import url(https://evil.example/)</style></svg>`;
    expect(code(() => validateUpload({ bytes: bytes(evil), filename: "icon.svg" }))).toBe("unsupported_media_type");
    const v = validateUpload({ bytes: bytes(evil), filename: "icon.svg" }, { allowSvg: true });
    const out = new TextDecoder().decode(v.bytes);
    expect(out).not.toMatch(/script|onload|javascript|foreignObject|evil\.example|<style|<a /i);
    expect(out).toContain('<use href="#ok"/>');
    expect(out).toContain('fill="url(#g)"');
    expect(v).toMatchObject({ width: 24, height: 24 });
  });

  it("refuses DTDs and unparseable SVG", () => {
    expect(() => sanitizeSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>')).toThrow(BuilderError);
    expect(() => sanitizeSvg("<svg><rect width=1 <<</svg>")).toThrow(BuilderError);
    expect(sanitizeSvg('<svg viewBox="0 0 10 10"><g><rect width="1"/></g></svg>')).toBe('<svg viewBox="0 0 10 10"><g><rect width="1"/></g></svg>');
  });

  it("slugify transliterates Turkish letters", () => {
    expect(slugify("İstanbul Şube — Öğle Menüsü")).toBe("istanbul-sube-ogle-menusu");
  });
});

describe("mediaRepo", () => {
  it("uploads, lists, updates, builds ImageRefs and deletes", async () => {
    const blobs = memoryBlobs("/media");
    const media = mediaRepo(memoryStore(), blobs, { now: () => new Date("2026-12-07T10:00:00Z") });
    const a = await media.upload({ bytes: fixtures.png(1200, 800), filename: "Front door.png" }, "usr_1");
    expect(a.blobKey).toMatch(/^2026\/12\/[0-9a-f]{12}-front-door\.png$/);
    expect(a.url).toBe(`/media/${a.blobKey}`);
    expect(blobs.size).toBe(1);
    expect(() => toImageRef(a)).toThrow(/alt text/i);
    expect(toImageRef(a, { decorative: true })).toMatchObject({ alt: "", decorative: true, width: 1200 });
    const b = await media.update(a.id, { alt: { en: "Bakery front door", tr: "Fırın kapısı" } });
    expect(toImageRef(b, { locale: "tr" })).toMatchObject({ src: a.url, alt: { en: "Bakery front door", tr: "Fırın kapısı" }, assetId: a.id });
    await media.upload({ bytes: bytes("%PDF-1.7"), filename: "menu.pdf" });
    expect((await media.list({ type: "image/" })).items).toHaveLength(1);
    expect((await media.list()).items).toHaveLength(2);
    expect(await media.remove(a.id)).toBe(true);
    expect(blobs.size).toBe(1);
  });
});

describe("fsBlobs (Node)", () => {
  it("writes, reads and deletes inside its directory only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vamos-blobs-"));
    try {
      const blobs = fsBlobs(dir, "/media");
      await blobs.put("2026/12/a.png", fixtures.png(1, 1), { contentType: "image/png" });
      const got = await blobs.get("2026/12/a.png");
      expect(got?.contentType).toBe("image/png");
      expect(got?.bytes.byteLength).toBe(fixtures.png(1, 1).byteLength);
      await blobs.delete("2026/12/a.png");
      expect(await blobs.get("2026/12/a.png")).toBeNull();
      await expect(blobs.put("../escape.png", new Uint8Array([1]), { contentType: "image/png" })).rejects.toThrow();
      expect(blobs.url("2026/12/a.png")).toBe("/media/2026/12/a.png");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
