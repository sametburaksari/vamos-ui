// Media bytes live behind a BlobStore; metadata lives in the DataStore (media repo).

export interface BlobPutOptions {
  contentType: string;
  /** Default: one year, immutable (keys are content-addressed). */
  cacheControl?: string;
}

export interface BlobObject {
  bytes: Uint8Array;
  contentType: string;
}

export interface BlobStore {
  readonly kind: string;
  put(key: string, bytes: Uint8Array, opts: BlobPutOptions): Promise<void>;
  get(key: string): Promise<BlobObject | null>;
  delete(key: string): Promise<void>;
  /** Public URL the site uses in `<img src>`. */
  url(key: string): string;
}

export const DEFAULT_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** Keys: `[a-z0-9]` path segments with `._-`, no `..`, max 512 chars. */
export const BLOB_KEY_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

export function assertBlobKey(key: string): void {
  if (key.length > 512 || !BLOB_KEY_RE.test(key)) throw new TypeError(`blobs: invalid key "${key.slice(0, 60)}"`);
}

const joinUrl = (base: string, key: string) => `${base.replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;

/**
 * In-process blobs (tests, demos). Serve them with `mediaHandler` from `@vamos-ui/builder/server`.
 */
export function memoryBlobs(publicBase = "/media"): BlobStore & { readonly size: number } {
  const map = new Map<string, BlobObject>();
  return {
    kind: "memory",
    get size() {
      return map.size;
    },
    async put(key, bytes, opts) {
      assertBlobKey(key);
      map.set(key, { bytes: new Uint8Array(bytes), contentType: opts.contentType });
    },
    async get(key) {
      assertBlobKey(key);
      const o = map.get(key);
      return o ? { bytes: new Uint8Array(o.bytes), contentType: o.contentType } : null;
    },
    async delete(key) {
      assertBlobKey(key);
      map.delete(key);
    },
    url: (key) => joinUrl(publicBase, key),
  };
}

export { joinUrl };
