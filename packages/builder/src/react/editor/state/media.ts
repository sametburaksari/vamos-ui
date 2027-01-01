// The kit's MediaAdapter over the builder admin API (`client.media`), so the kit MediaPicker /
// MediaLibrary work unchanged inside the editor. Plus asset → `ImageRef` for block props.

import type { ImageRef } from "@vamos-ui/react/blocks/schema";
import type { MediaAdapter, MediaAsset as KitAsset, MediaKind } from "@vamos-ui/react/media";
import type { AdminClient } from "../../../api/client";
import type { MediaAsset } from "../../../model/schemas";

const kindOf = (mime: string): MediaKind =>
  mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : mime === "application/pdf" || mime.startsWith("text/") ? "document" : /zip|tar|gzip/.test(mime) ? "archive" : "other";

const altText = (alt: MediaAsset["alt"], locale: string): string => (typeof alt === "string" ? alt : alt ? (alt[locale] ?? Object.values(alt)[0] ?? "") : "");

/** Builder asset → kit asset. */
export function toKitAsset(a: MediaAsset, locale: string): KitAsset {
  return {
    id: a.id,
    kind: kindOf(a.mime),
    mime: a.mime,
    filename: a.filename,
    size: a.size,
    url: a.url,
    ...(a.width ? { width: a.width } : {}),
    ...(a.height ? { height: a.height } : {}),
    alt: altText(a.alt, locale),
    createdAt: a.createdAt,
  };
}

export function mediaAdapter(client: AdminClient, locale: string): MediaAdapter {
  return {
    async list(q) {
      const kind = Array.isArray(q.kind) ? q.kind[0] : q.kind;
      const r = await client.media.list({ q: q.search || undefined, type: kind === "image" || q.accept?.startsWith("image/") ? "image" : undefined, cursor: q.cursor, limit: q.limit });
      return { items: r.items.map((a) => toKitAsset(a, locale)), ...(r.cursor ? { nextCursor: r.cursor } : {}) };
    },
    async get(id) {
      return toKitAsset(await client.media.get(id), locale);
    },
    async upload(file, o) {
      o.onProgress({ loaded: 0, total: file.size });
      const a = await client.media.upload(file, { filename: file.name, ...(o.alt ? { alt: o.alt } : {}) });
      o.onProgress({ loaded: file.size, total: file.size });
      return toKitAsset(a, locale);
    },
    async update(id, patch) {
      const a = await client.media.update(id, patch.alt !== undefined ? { alt: patch.alt } : {});
      return toKitAsset(a, locale);
    },
    async remove(ids) {
      for (const id of ids) await client.media.remove(id);
    },
    capabilities: { accept: "image/*,video/*,application/pdf", folders: false, replace: false, edit: true, trash: false, bulk: false },
  };
}

/** A picked asset → the `ImageRef` stored in block props (alt kept per use). */
export function assetToImageRef(asset: Pick<KitAsset, "id" | "url" | "width" | "height" | "alt">, prev?: Partial<ImageRef>): ImageRef | null {
  if (!asset.width || !asset.height) return null;
  const alt = prev?.alt ?? (asset.alt || undefined);
  return {
    src: asset.url,
    width: asset.width,
    height: asset.height,
    assetId: asset.id,
    ...(prev?.decorative ? { decorative: true } : {}),
    ...(alt !== undefined ? { alt } : {}),
    ...(prev?.focal ? { focal: prev.focal } : {}),
  };
}
