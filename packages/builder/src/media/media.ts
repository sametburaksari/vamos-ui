// Media library: asset metadata in the DataStore, bytes in a BlobStore.

import { newId, type DataStore } from "@vamos-ui/react/data";
import { pickLocale, type ImageRef } from "@vamos-ui/react/blocks/schema";
import { BuilderError, parseOrThrow } from "../errors";
import { sha256Hex } from "../crypto";
import { MediaPatchSchema, type MediaAsset } from "../model/schemas";
import { COLLECTIONS as C, systemClock, type Clock } from "../repo/collections";
import type { BlobStore } from "./blobs";
import { validateUpload, type UploadPolicy } from "./upload";

export interface MediaRepoOptions {
  now?: Clock;
  policy?: UploadPolicy;
}

export type MediaRepo = ReturnType<typeof mediaRepo>;

export function mediaRepo(store: DataStore, blobs: BlobStore, opts: MediaRepoOptions = {}) {
  const now = opts.now ?? systemClock;
  const repo = {
    async upload(file: { bytes: Uint8Array; filename: string; alt?: MediaAsset["alt"] }, actor?: string): Promise<MediaAsset> {
      const v = validateUpload(file, opts.policy);
      const at = now();
      const hash = await sha256Hex(v.bytes);
      const blobKey = `${at.getUTCFullYear()}/${String(at.getUTCMonth() + 1).padStart(2, "0")}/${hash.slice(0, 12)}-${v.name}.${v.ext}`;
      await blobs.put(blobKey, v.bytes, { contentType: v.mime });
      const asset: MediaAsset = {
        id: newId("med"),
        blobKey,
        url: blobs.url(blobKey),
        filename: `${v.name}.${v.ext}`,
        mime: v.mime,
        size: v.bytes.byteLength,
        ...(v.width ? { width: v.width, height: v.height } : {}),
        ...(file.alt !== undefined ? { alt: file.alt } : {}),
        sha256: hash,
        createdAt: at.toISOString(),
        ...(actor ? { createdBy: actor } : {}),
      };
      await store.put(C.media, asset.id, asset, { ifVersion: 0 });
      return asset;
    },
    async get(id: string): Promise<MediaAsset | null> {
      return (await store.get<MediaAsset>(C.media, id))?.value ?? null;
    },
    /** Newest first; `type` filters by MIME prefix ("image/"). */
    async list(o: { q?: string; type?: string; limit?: number; cursor?: string } = {}): Promise<{ items: MediaAsset[]; cursor?: string }> {
      const page = await store.list<MediaAsset>(C.media, { reverse: true, limit: o.limit ?? 60, cursor: o.cursor });
      const q = o.q?.toLocaleLowerCase();
      const items = page.items
        .map((r) => r.value)
        .filter((a) => (!o.type || a.mime.startsWith(o.type)) && (!q || a.filename.includes(q) || JSON.stringify(a.alt ?? "").toLocaleLowerCase().includes(q)));
      return { items, ...(page.cursor ? { cursor: page.cursor } : {}) };
    },
    async update(id: string, patch: { alt?: MediaAsset["alt"]; filename?: string }): Promise<MediaAsset> {
      const data = parseOrThrow(MediaPatchSchema, patch);
      const cur = await store.get<MediaAsset>(C.media, id);
      if (!cur) throw new BuilderError("not_found", "File not found.");
      const next: MediaAsset = { ...cur.value, ...(data.alt !== undefined ? { alt: data.alt as MediaAsset["alt"] } : {}), ...(data.filename ? { filename: data.filename } : {}) };
      await store.put(C.media, id, next, { ifVersion: cur.version });
      return next;
    },
    async remove(id: string): Promise<boolean> {
      const cur = await repo.get(id);
      if (!cur) return false;
      await blobs.delete(cur.blobKey);
      return store.delete(C.media, id);
    },
  };
  return repo;
}

/**
 * The `ImageRef` stored in a block. Alt text is required when an image is used: pass `alt`, or set
 * it on the asset, or mark the use `decorative`.
 */
export function toImageRef(asset: MediaAsset, use: { alt?: ImageRef["alt"]; decorative?: boolean; locale?: string } = {}): ImageRef {
  if (!asset.mime.startsWith("image/") || !asset.width || !asset.height) throw new BuilderError("bad_request", "Only images with known dimensions can be placed in a block.");
  const alt = use.alt ?? asset.alt;
  const text = typeof alt === "string" ? alt : alt ? pickLocale(alt, use.locale ?? "en") : undefined;
  if (!use.decorative && !text?.trim()) throw new BuilderError("validation_failed", "Describe the image (alt text) or mark it as decorative.", [{ path: "alt", message: "Alt text is required." }]);
  return {
    src: asset.url,
    width: asset.width,
    height: asset.height,
    assetId: asset.id,
    ...(use.decorative ? { decorative: true, alt: "" } : { alt: alt! }),
  };
}
