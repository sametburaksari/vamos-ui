import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { createAdminApi } from "../../api/admin-api";
import { createAdminClient } from "../../api/client";
import { memoryBlobs } from "../../media/blobs";
import { testRegistry } from "../../test-fixtures";
import { clientMediaAdapter } from "./media-adapter";

const ORIGIN = "https://bakery.example";

function png(w: number, h: number): Uint8Array<ArrayBuffer> {
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be(13), 0x49, 0x48, 0x44, 0x52, ...be(w), ...be(h), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
}

async function setup() {
  const api = createAdminApi({ store: memoryStore(), blobs: memoryBlobs("/media"), registry: testRegistry, auth: { iterations: 1000 } });
  const jar = new Map<string, string>();
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("origin", ORIGIN);
    if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await api(new Request(String(input), { ...init, headers }));
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(";")[0]!.split("=");
      jar.set(k!, v!);
    }
    return res;
  }) as typeof fetch;
  const client = createAdminClient(`${ORIGIN}/admin/api`, fetchImpl);
  await client.setup({ email: "ada@example.test", name: "Ada Lovelace", password: "correct horse battery", siteName: "Northwind" });
  return client;
}

describe("clientMediaAdapter", () => {
  it("uploads, lists with usage, edits alt per locale and deletes", async () => {
    const client = await setup();
    const media = clientMediaAdapter(client, { locale: "en", fetchUploads: true, pageHref: (id) => `/admin/pages/${id}/edit` });
    const progress: number[] = [];
    const file = new File([png(640, 480)], "loaf.png", { type: "image/png" });
    const asset = await media.upload(file, { signal: new AbortController().signal, onProgress: (p) => progress.push(p.loaded / p.total), alt: "A fresh loaf" });
    expect(asset).toMatchObject({ kind: "image", mime: "image/png", width: 640, height: 480, alt: "A fresh loaf", filename: "loaf.png" });
    expect(progress.at(-1)).toBe(1);

    // A page that uses the image shows up as usage.
    const page = await client.pages.create({ title: "Bread", slugs: { en: "bread" }, doc: { version: 1, blocks: [{ id: "b_hero0001", type: "hero", props: { title: "Bread", image: { src: asset.url } } } as never] } });
    const listed = await media.list({});
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]!.usage).toEqual({ count: 1, items: [{ id: page.id, type: "page", title: "Bread", href: `/admin/pages/${page.id}/edit` }] });

    const updated = await media.update(asset.id, { alt: "Sourdough on a board" });
    expect(updated.alt).toBe("Sourdough on a board");
    expect((await client.media.get(asset.id)).alt).toBe("Sourdough on a board");

    expect((await media.list({ kind: "video" })).items).toHaveLength(0);
    await media.remove([asset.id]);
    expect((await media.list({})).items).toHaveLength(0);
  });

  it("reports read-only capabilities", () => {
    const media = clientMediaAdapter(createAdminClient("/x"), { locale: "tr", writable: false, usage: false });
    expect(media.capabilities).toMatchObject({ edit: false, bulk: false, folders: false });
  });
});
