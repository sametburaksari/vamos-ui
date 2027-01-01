---
"@vamos-ui/react": minor
---

Data adapters for `@vamos-ui/react/data`: `d1Store` (Cloudflare D1), `postgresStore` + `fromPgPool` (any Postgres client via a query function), `upstashStore` (Upstash Redis REST, compare-and-set in Lua) and `kvStore` (Workers KV, best-effort, `atomic: false`). New Node-only entry `@vamos-ui/react/data/sqlite` with `sqliteStore` for `node:sqlite` and better-sqlite3. All share one layout (collection, key, JSON value, version, updated_at), byte-order keys and single-statement compare-and-set; tables are created on first use. `memoryStore` now compares `start`/`end` in byte order too (keys outside the Basic Multilingual Plane were misordered), and the conformance suite gained cases for that and for combined ranges.
