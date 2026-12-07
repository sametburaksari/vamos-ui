// NODE-ONLY: filesystem BlobStore (VPS / single server). Imported from `@vamos-ui/builder/node`,
// never from the edge-safe entries. Files are written atomically (temp file + rename).
//
//   import { fsBlobs } from "@vamos-ui/builder/node";
//   const blobs = fsBlobs("/var/www/site/public/media", "/media");

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { assertBlobKey, joinUrl, type BlobStore } from "./blobs";

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

export function fsBlobs(dir: string, publicBase = "/media"): BlobStore {
  const root = resolve(dir);
  const pathOf = (key: string) => {
    assertBlobKey(key);
    const p = resolve(join(root, ...key.split("/")));
    if (!p.startsWith(root + sep)) throw new TypeError("blobs: key escapes the media directory");
    return p;
  };
  return {
    kind: "fs",
    async put(key, bytes) {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, bytes);
      await rename(tmp, p);
    },
    async get(key) {
      try {
        const bytes = new Uint8Array(await readFile(pathOf(key)));
        const ext = key.split(".").pop()?.toLowerCase() ?? "";
        return { bytes, contentType: TYPES[ext] ?? "application/octet-stream" };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async delete(key) {
      await rm(pathOf(key), { force: true });
    },
    url: (key) => joinUrl(publicBase, key),
  };
}
