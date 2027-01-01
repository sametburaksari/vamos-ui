// Public API of @vamos-ui/react/data — the storage contract shared by the builder and the store.
// React-free. Adapters for SQLite, Cloudflare D1/KV, Postgres and Upstash live next to it.
export {
  DataConflictError,
  isConflict,
  assertCollection,
  assertKey,
  clampLimit,
  encodeCursor,
  decodeCursor,
  COLLECTION_RE,
  KEY_MAX,
  type DataStore,
  type DataRecord,
  type PutOptions,
  type ListOptions,
  type ListResult,
} from "./types";
export { memoryStore, byteCompare } from "./memory";
export { d1Store, type D1DatabaseLike, type D1PreparedStatementLike } from "./d1";
export { postgresStore, fromPgPool, type PostgresQuery, type PostgresStoreOptions, type PgPoolLike } from "./postgres";
export { upstashStore, type UpstashStoreOptions } from "./upstash";
export { kvStore, type KVNamespaceLike, type KvStoreOptions } from "./kv";
export type { SqlStoreOptions } from "./sql";
// SQLite (Node-only) is a separate entry: @vamos-ui/react/data/sqlite
export { updateRecord, listAll, namespaced, newId, type UpdateOptions } from "./helpers";
