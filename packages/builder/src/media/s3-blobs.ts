// S3-compatible BlobStore (AWS S3, Cloudflare R2, MinIO, Backblaze B2 S3 API) over fetch + SigV4.
//
//   // Cloudflare R2
//   s3Blobs({ endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`, region: "auto", bucket: "site-media",
//             accessKeyId, secretAccessKey, publicBase: "https://media.example.com" })
//   // AWS S3
//   s3Blobs({ endpoint: "https://s3.eu-central-1.amazonaws.com", region: "eu-central-1", bucket: "site-media", … })

import { sha256Hex } from "../crypto";
import { assertBlobKey, DEFAULT_CACHE_CONTROL, joinUrl, type BlobStore } from "./blobs";
import { presignUrl, signRequest, uriEncode, type SigV4Credentials } from "./sigv4";

export interface S3BlobsOptions extends SigV4Credentials {
  /** `https://s3.<region>.amazonaws.com`, `https://<account>.r2.cloudflarestorage.com`, … */
  endpoint: string;
  bucket: string;
  /** "auto" for R2. */
  region: string;
  /** Public origin for `url()` (bucket custom domain / CDN). Default: the path-style object URL. */
  publicBase?: string;
  /** Path style `endpoint/bucket/key` (default, works everywhere) or virtual-host `bucket.endpoint/key`. */
  pathStyle?: boolean;
  /** Key prefix inside the bucket ("media/"). */
  prefix?: string;
  fetch?: typeof fetch;
  /** Clock (tests). */
  now?: () => Date;
}

export function s3Blobs(opts: S3BlobsOptions): BlobStore & { presign(key: string, expiresIn?: number): Promise<string> } {
  const f = opts.fetch ?? globalThis.fetch;
  const pathStyle = opts.pathStyle ?? true;
  const endpoint = new URL(opts.endpoint);
  const creds: SigV4Credentials = { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey, ...(opts.sessionToken ? { sessionToken: opts.sessionToken } : {}) };
  const sig = () => ({ region: opts.region, service: "s3", date: opts.now?.() ?? new Date() });

  const objectUrl = (key: string) => {
    assertBlobKey(key);
    const path = `${opts.prefix ?? ""}${key}`.split("/").map(uriEncode).join("/");
    return pathStyle ? `${endpoint.origin}/${opts.bucket}/${path}` : `${endpoint.protocol}//${opts.bucket}.${endpoint.host}/${path}`;
  };

  async function send(method: string, key: string, body?: Uint8Array, headers: Record<string, string> = {}): Promise<Response> {
    const url = objectUrl(key);
    const payloadHash = await sha256Hex(body ?? new Uint8Array());
    const signed = await signRequest({ method, url, headers: { ...headers, "x-amz-content-sha256": payloadHash }, payloadHash }, creds, sig());
    const { host: _host, ...send } = signed.headers;
    return f(url, { method, headers: send, ...(body ? { body: body as BodyInit } : {}) });
  }

  async function fail(res: Response, what: string): Promise<never> {
    const text = await res.text().catch(() => "");
    const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1];
    throw new Error(`s3Blobs: ${what} failed (${res.status}${code ? ` ${code}` : ""})`);
  }

  return {
    kind: "s3",
    async put(key, bytes, o) {
      const res = await send("PUT", key, bytes, { "content-type": o.contentType, "cache-control": o.cacheControl ?? DEFAULT_CACHE_CONTROL });
      if (!res.ok) await fail(res, `PUT ${key}`);
    },
    async get(key) {
      const res = await send("GET", key);
      if (res.status === 404) return null;
      if (!res.ok) await fail(res, `GET ${key}`);
      return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get("content-type") ?? "application/octet-stream" };
    },
    async delete(key) {
      const res = await send("DELETE", key);
      if (!res.ok && res.status !== 404) await fail(res, `DELETE ${key}`);
    },
    url: (key) => (opts.publicBase ? joinUrl(opts.publicBase, `${opts.prefix ?? ""}${key}`) : objectUrl(key)),
    presign: (key, expiresIn = 3600) => presignUrl({ method: "GET", url: objectUrl(key), expiresIn }, creds, sig()),
  };
}
