// The site's database and media store. NODE-ONLY: SQLite through Node's built-in `node:sqlite`
// (Node 22.13+) and media files on disk, both under DATA_DIR (default ./.data).
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { sqliteStore } from "@vamos-ui/react/data/sqlite";
import type { DataStore } from "@vamos-ui/react/data";
import { fsBlobs } from "@vamos-ui/builder/node";
import type { BlobStore } from "@vamos-ui/builder";
import { env } from "./env";

interface Handles {
  dir: string;
  db: DatabaseSync;
  store: DataStore;
  blobs: BlobStore;
}

// One handle per process (dev reloads modules; the database stays open).
const g = globalThis as typeof globalThis & { __vamosSite?: Handles };

export function openData(dir = env.dataDir()): Handles {
  if (g.__vamosSite?.dir === dir) return g.__vamosSite;
  mkdirSync(path.join(dir, "media"), { recursive: true });
  // getBuiltinModule keeps bundlers from trying to resolve `node:sqlite`.
  const { DatabaseSync: Db } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const db = new Db(path.join(dir, "site.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  const handles: Handles = { dir, db, store: sqliteStore(db), blobs: fsBlobs(path.join(dir, "media"), "/media") };
  g.__vamosSite = handles;
  return handles;
}

export const store = (): DataStore => openData().store;
export const blobs = (): BlobStore => openData().blobs;
