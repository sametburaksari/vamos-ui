// Serves blobs for stores without their own public URL (memoryBlobs, fsBlobs outside /public).

import { BLOB_KEY_RE, DEFAULT_CACHE_CONTROL, type BlobStore } from "../media/blobs";

/** `GET {basePath}/{key}` → the blob. Everything else → 404. */
export function mediaHandler(blobs: BlobStore, opts: { basePath?: string } = {}): (req: Request) => Promise<Response> {
  const base = (opts.basePath ?? "/media").replace(/\/+$/, "");
  return async (req) => {
    const method = req.method.toUpperCase();
    const url = new URL(req.url);
    if ((method !== "GET" && method !== "HEAD") || !url.pathname.startsWith(`${base}/`)) return new Response("Not found", { status: 404 });
    let key: string;
    try {
      key = decodeURIComponent(url.pathname.slice(base.length + 1));
    } catch {
      return new Response("Not found", { status: 404 });
    }
    if (!BLOB_KEY_RE.test(key)) return new Response("Not found", { status: 404 });
    const obj = await blobs.get(key);
    if (!obj) return new Response("Not found", { status: 404 });
    const headers: Record<string, string> = {
      "content-type": obj.contentType,
      "content-length": String(obj.bytes.byteLength),
      "cache-control": DEFAULT_CACHE_CONTROL,
      "x-content-type-options": "nosniff",
    };
    // Uploaded SVGs are sanitized; this CSP is a second fence when one is opened directly.
    if (obj.contentType === "image/svg+xml") headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    return new Response(method === "HEAD" ? null : (obj.bytes as BodyInit), { status: 200, headers });
  };
}
