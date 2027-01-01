import { afterAll, describe, expect, it } from "vitest";
import { describeDataStore } from "./testing";
import { upstashStore } from "./upstash";
import { fakeUpstash } from "./_fixtures";
import { hasRedisServer, startRedis } from "./_fixtures-redis";

describeDataStore("upstash (fake REST)", () => {
  const f = fakeUpstash();
  return upstashStore({ url: "https://fake.upstash.io/", token: "test-token", fetch: f.fetch });
});

describe("upstashStore", () => {
  it("sends the bearer token and surfaces REST errors", async () => {
    const f = fakeUpstash("right");
    await expect(upstashStore({ url: "https://x", token: "wrong", fetch: f.fetch }).get("c", "k")).rejects.toThrow(/Unauthorized/);
  });

  it("keeps a collection in one hash + one sorted set under the prefix", async () => {
    const f = fakeUpstash();
    const s = upstashStore({ url: "https://x", token: "test-token", fetch: f.fetch, prefix: "site1:" });
    await s.put("pages", "home", { t: 1 });
    expect([...f.hashes.keys()]).toEqual(["site1:{pages}:h"]);
    expect([...f.zsets.get("site1:{pages}:z")!]).toEqual(["home"]);
    await s.delete("pages", "home");
    expect(f.zsets.get("site1:{pages}:z")!.size).toBe(0);
  });
});

// The same suite against a real redis-server (verifies the Lua scripts), when one is installed.
const real = hasRedisServer();
let redis: Awaited<ReturnType<typeof startRedis>> | undefined;
let started: Promise<Awaited<ReturnType<typeof startRedis>>> | undefined;
let n = 0;
afterAll(async () => {
  await redis?.stop();
});
if (real) {
  describeDataStore("upstash (real redis-server via REST shim)", async () => {
    redis = await (started ??= startRedis());
    return upstashStore({ url: "http://local", token: "t", fetch: redis.fetch, prefix: `r${++n}:` });
  });
} else {
  describe.skip("upstash (real redis-server)", () => it("needs redis-server", () => {}));
}
