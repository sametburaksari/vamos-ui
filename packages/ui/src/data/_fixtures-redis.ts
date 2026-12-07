// Test-only (Node): runs a throwaway redis-server and exposes it as an Upstash-style REST `fetch`,
// so the Lua scripts of upstashStore run on real Redis. Skipped when redis-server is not installed.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import net from "node:net";

export const hasRedisServer = (): boolean => {
  try {
    return spawnSync("redis-server", ["--version"]).status === 0;
  } catch {
    return false;
  }
};

type Reply = string | number | null | Reply[] | Error;

function parse(buf: Buffer, at: number): [Reply, number] | undefined {
  const eol = buf.indexOf("\r\n", at);
  if (eol < 0) return undefined;
  const type = String.fromCharCode(buf[at]!);
  const line = buf.toString("utf8", at + 1, eol);
  const next = eol + 2;
  if (type === "+") return [line, next];
  if (type === "-") return [new Error(line), next];
  if (type === ":") return [Number(line), next];
  if (type === "$") {
    const len = Number(line);
    if (len < 0) return [null, next];
    if (buf.length < next + len + 2) return undefined;
    return [buf.toString("utf8", next, next + len), next + len + 2];
  }
  if (type === "*") {
    const n = Number(line);
    if (n < 0) return [null, next];
    const out: Reply[] = [];
    let pos = next;
    for (let i = 0; i < n; i++) {
      const r = parse(buf, pos);
      if (!r) return undefined;
      out.push(r[0]);
      pos = r[1];
    }
    return [out, pos];
  }
  throw new Error(`resp: unexpected ${type}`);
}

export async function startRedis(): Promise<{ fetch: typeof fetch; stop: () => Promise<void> }> {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc: ChildProcess = spawn("redis-server", ["--port", String(port), "--save", "", "--appendonly", "no", "--bind", "127.0.0.1"], { stdio: "ignore" });
  let sock: net.Socket | undefined;
  for (let i = 0; i < 50 && !sock; i++) {
    await new Promise((r) => setTimeout(r, 50));
    sock = await new Promise<net.Socket | undefined>((resolve) => {
      const s = net.createConnection({ port, host: "127.0.0.1" }, () => resolve(s));
      s.once("error", () => resolve(undefined));
    });
  }
  if (!sock) {
    proc.kill();
    throw new Error("redis-server did not start");
  }
  const waiting: ((r: Reply) => void)[] = [];
  let buf = Buffer.alloc(0);
  sock.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const r = parse(buf, 0);
      if (!r) break;
      buf = buf.subarray(r[1]);
      waiting.shift()!(r[0]);
    }
  });
  const send = (args: string[]) =>
    new Promise<Reply>((resolve) => {
      waiting.push(resolve);
      let out = `*${args.length}\r\n`;
      for (const a of args) out += `$${Buffer.byteLength(a)}\r\n${a}\r\n`;
      sock!.write(out);
    });
  const fetchFn = async (_url: RequestInfo | URL, init?: RequestInit) => {
    const args = (JSON.parse(String(init?.body)) as unknown[]).map(String);
    const reply = await send(args);
    if (reply instanceof Error) return Response.json({ error: reply.message }, { status: 400 });
    return Response.json({ result: reply });
  };
  return {
    fetch: fetchFn as typeof fetch,
    stop: async () => {
      sock!.destroy();
      proc.kill();
    },
  };
}
