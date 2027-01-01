// Bridges the admin API's media routes to the kit's `MediaAdapter`, so the kit's Media library,
// Media picker and Image field work against the site's own storage. Uploads go through XHR for
// progress events (fetch has none); usage ("used on 3 pages") is computed by scanning page docs.

import type { MediaAdapter, MediaAsset as KitAsset, MediaKind } from "@vamos-ui/react/media";
import { AdminApiError, type AdminClient } from "../../api/client";
import type { MediaAsset } from "../../model/schemas";
import { pickText } from "./router";

export interface ClientMediaAdapterOptions {
  /** Admin API base for XHR uploads (default `/admin/api`). */
  apiBase?: string;
  /** Alt text language (alt may be stored per locale). */
  locale: string;
  /** Upload, edit and delete. Default `true`. */
  writable?: boolean;
  /** Admin UI href of a page in the editor, for "Used in" links. */
  pageHref?: (id: string) => string;
  /** Scan pages for usage. Pass `false` for very large sites. Default: up to 150 pages. */
  usage?: false | { maxPages?: number };
  /** Use fetch instead of XHR (no progress); tests and non-browser runtimes. */
  fetchUploads?: boolean;
}

const KINDS: Record<string, string> = { image: "image/", video: "video/", audio: "audio/", document: "application/pdf" };

function kindOf(mime: string): MediaKind {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime === "application/pdf" || mime.startsWith("text/")) return "document";
  if (/zip|compressed|tar/.test(mime)) return "archive";
  return "other";
}

type Usage = NonNullable<KitAsset["usage"]>;

export function toKitAsset(a: MediaAsset, locale: string, usage?: Usage): KitAsset {
  return {
    id: a.id,
    kind: kindOf(a.mime),
    mime: a.mime,
    filename: a.filename,
    size: a.size,
    url: a.url,
    ...(a.width ? { width: a.width } : {}),
    ...(a.height ? { height: a.height } : {}),
    alt: pickText(a.alt, locale),
    createdAt: a.createdAt,
    ...(usage ? { usage } : {}),
  };
}

/** Kit `MediaAdapter` over `client.media`. */
export function clientMediaAdapter(client: AdminClient, opts: ClientMediaAdapterOptions): MediaAdapter {
  const { locale } = opts;
  const apiBase = (opts.apiBase ?? "/admin/api").replace(/\/+$/, "");
  const raw = new Map<string, MediaAsset>();
  let usageIndex: { at: number; promise: Promise<Map<string, Usage>> } | null = null;

  const buildUsage = async (): Promise<Map<string, Usage>> => {
    const out = new Map<string, Usage>();
    if (opts.usage === false) return out;
    const max = opts.usage?.maxPages ?? 150;
    const pages = (await client.pages.list()).slice(0, max);
    const docs = await Promise.all(pages.map((p) => client.pages.get(p.id).catch(() => null)));
    const sources: { id: string; type: string; title: string; href?: string; text: string }[] = [];
    for (const page of docs) {
      if (!page) continue;
      sources.push({ id: page.id, type: "page", title: pickText(page.title, locale), ...(opts.pageHref ? { href: opts.pageHref(page.id) } : {}), text: JSON.stringify([page.draft, page.published, page.scheduled]) });
    }
    const site = await client.site.get().catch(() => null);
    if (site) sources.push({ id: "site", type: "site", title: site.name, text: JSON.stringify({ brand: site.brand, seo: site.seo, regions: site.regions }) });
    for (const a of raw.values()) {
      const items = sources.filter((s) => s.text.includes(a.url) || s.text.includes(`"${a.id}"`)).map(({ text: _t, ...rest }) => rest);
      out.set(a.id, { count: items.length, items });
    }
    return out;
  };
  const usageFor = async (): Promise<Map<string, Usage>> => {
    if (opts.usage === false) return new Map();
    if (!usageIndex || Date.now() - usageIndex.at > 30_000) usageIndex = { at: Date.now(), promise: buildUsage().catch(() => new Map()) };
    return usageIndex.promise;
  };
  const invalidate = () => {
    usageIndex = null;
  };
  const kit = async (a: MediaAsset) => {
    raw.set(a.id, a);
    return toKitAsset(a, locale);
  };

  const uploadXhr = (file: File, o: { alt?: string; signal: AbortSignal; onProgress: (p: { loaded: number; total: number }) => void }) =>
    new Promise<MediaAsset>((resolve, reject) => {
      if (o.signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      const form = new FormData();
      form.set("file", file, file.name);
      if (o.alt) form.set("alt", o.alt);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${apiBase}/media`);
      xhr.withCredentials = true;
      xhr.setRequestHeader("accept", "application/json");
      xhr.setRequestHeader("x-vamos-csrf", "1");
      xhr.upload.onprogress = (e) => e.lengthComputable && o.onProgress({ loaded: e.loaded, total: e.total });
      xhr.onload = () => {
        let data: unknown;
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
        } catch {
          data = undefined;
        }
        if (xhr.status >= 200 && xhr.status < 300) return resolve(data as MediaAsset);
        const err = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
        reject(new AdminApiError(xhr.status, err?.code ?? "internal", err?.message ?? `Upload failed (${xhr.status}).`));
      };
      xhr.onerror = () => reject(new AdminApiError(0, "internal", "The upload could not reach the server."));
      xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
      o.signal.addEventListener("abort", () => xhr.abort(), { once: true });
      xhr.send(form);
    });

  const writable = opts.writable ?? true;
  return {
    capabilities: { folders: false, replace: false, edit: writable, trash: false, bulk: writable },
    async list(q) {
      const kind = Array.isArray(q.kind) ? (q.kind.length === 1 ? q.kind[0] : undefined) : q.kind;
      const page = await client.media.list({
        ...(q.search ? { q: q.search } : {}),
        ...(kind && KINDS[kind] ? { type: KINDS[kind] } : {}),
        ...(q.cursor ? { cursor: q.cursor } : {}),
        limit: q.limit ?? 60,
      });
      for (const a of page.items) raw.set(a.id, a);
      const usage = await usageFor();
      let items = page.items.map((a) => toKitAsset(a, locale, usage.get(a.id) ?? (opts.usage === false ? undefined : { count: 0, items: [] })));
      if (q.sort === "name") items = items.sort((a, b) => a.filename.localeCompare(b.filename));
      else if (q.sort === "size") items = items.sort((a, b) => b.size - a.size);
      else if (q.sort === "oldest") items = items.reverse();
      return { items, ...(page.cursor ? { nextCursor: page.cursor } : {}) };
    },
    async get(id) {
      const a = await client.media.get(id);
      raw.set(a.id, a);
      const usage = (await usageFor()).get(a.id);
      return toKitAsset(a, locale, usage);
    },
    async upload(file, o) {
      const a = opts.fetchUploads || typeof XMLHttpRequest === "undefined" ? await client.media.upload(file, { filename: file.name, ...(o.alt ? { alt: o.alt } : {}) }) : await uploadXhr(file, o);
      o.onProgress({ loaded: file.size, total: file.size });
      invalidate();
      return kit(a);
    },
    async update(id, patch) {
      if (patch.alt === undefined) return toKitAsset(raw.get(id) ?? (await client.media.get(id)), locale);
      const cur = raw.get(id) ?? (await client.media.get(id));
      const alt = cur.alt && typeof cur.alt === "object" ? { ...cur.alt, [locale]: patch.alt } : patch.alt;
      return kit(await client.media.update(id, { alt }));
    },
    async remove(ids) {
      await Promise.all(ids.map((id) => client.media.remove(id)));
      for (const id of ids) raw.delete(id);
      invalidate();
    },
  };
}
