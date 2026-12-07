/**
 * The storage contract every Vamos server feature writes through: pages and media (builder),
 * products, stock, orders and returns (commerce). One small interface, many adapters, so a site
 * runs the same code on a VPS (SQLite), Cloudflare (D1), Vercel (Postgres / Upstash) or in tests
 * (memory).
 *
 * Model: named collections of JSON records addressed by a string key. Every record carries a
 * `version` that grows by one on each write; writes may demand a version (compare-and-set), which
 * is how stock reservations and order status changes stay correct under concurrent requests.
 * Lists are ordered by key (byte order), so callers design keys for the order they need
 * (`2026-12-07T10:00:00Z_ord_123` sorts by time).
 *
 * React-free; uses only standard JS so it runs on Node 22+, edge runtimes, Deno and Bun.
 */

export interface DataRecord<T = unknown> {
  key: string;
  value: T;
  /** 1 after the first write, +1 on every write. */
  version: number;
  /** ISO time of the last write. */
  updatedAt: string;
}

export interface PutOptions {
  /**
   * Compare-and-set: write only when the current version equals this. `0` = only when the key
   * does not exist yet. Omitted = unconditional write.
   */
  ifVersion?: number;
}

export interface ListOptions {
  /** Only keys that start with this. */
  prefix?: string;
  /** Keys >= start (inclusive), after `prefix` filtering. */
  start?: string;
  /** Keys < end (exclusive). */
  end?: string;
  /** Page size. Default 100, max 1000. */
  limit?: number;
  /** Opaque cursor from a previous page. */
  cursor?: string;
  /** Descending key order. */
  reverse?: boolean;
}

export interface ListResult<T> {
  items: DataRecord<T>[];
  /** Present when more items follow. */
  cursor?: string;
}

export interface DataStore {
  /** A short adapter name ("memory", "sqlite", "d1", "postgres", "upstash", "kv"). */
  readonly kind: string;
  /**
   * False when the backend cannot do compare-and-set atomically (Workers KV): `ifVersion` is then
   * checked best effort. Stock and payment idempotency need an atomic store.
   */
  readonly atomic: boolean;
  get<T = unknown>(collection: string, key: string): Promise<DataRecord<T> | null>;
  /** Writes and returns the new record. Throws `DataConflictError` when `ifVersion` does not match. */
  put<T = unknown>(collection: string, key: string, value: T, opts?: PutOptions): Promise<DataRecord<T>>;
  /** True when something was deleted. Throws `DataConflictError` when `ifVersion` does not match. */
  delete(collection: string, key: string, opts?: PutOptions): Promise<boolean>;
  list<T = unknown>(collection: string, opts?: ListOptions): Promise<ListResult<T>>;
  /** Releases connections (optional). */
  close?(): Promise<void>;
}

export class DataConflictError extends Error {
  readonly code = "conflict" as const;
  constructor(
    readonly collection: string,
    readonly key: string,
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`data: version conflict on ${collection}/${key} (expected ${expected}, found ${actual})`);
    this.name = "DataConflictError";
  }
}

export const isConflict = (e: unknown): e is DataConflictError => e instanceof DataConflictError || (typeof e === "object" && e !== null && (e as { code?: unknown }).code === "conflict");

/** Collection names: lowercase letters, digits, `_` and `-`, 1–64 chars. */
export const COLLECTION_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
/** Keys: 1–512 chars, no control characters. */
export const KEY_MAX = 512;

export function assertCollection(collection: string): void {
  if (typeof collection !== "string" || !COLLECTION_RE.test(collection)) throw new TypeError(`data: invalid collection name "${collection}"`);
}

export function assertKey(key: string): void {
  // eslint-disable-next-line no-control-regex
  if (typeof key !== "string" || key.length === 0 || key.length > KEY_MAX || /[\u0000-\u001f\u007f]/.test(key)) throw new TypeError(`data: invalid key "${String(key).slice(0, 40)}"`);
}

export function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return 100;
  if (!Number.isFinite(limit) || limit < 1) return 1;
  return Math.min(1000, Math.floor(limit));
}

/** Cursor = base64url of the last key returned. Adapters may use it as-is. */
export function encodeCursor(key: string): string {
  const bytes = new TextEncoder().encode(key);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCursor(cursor: string): string {
  const b64 = cursor.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
