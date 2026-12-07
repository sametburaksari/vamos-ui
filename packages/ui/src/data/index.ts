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
export { updateRecord, listAll, namespaced, newId, type UpdateOptions } from "./helpers";
