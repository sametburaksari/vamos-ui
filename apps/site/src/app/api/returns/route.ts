// POST { number, email, lines: [{ lineIndex, qty }], reason, note? } → a return request.
import { body, json, sameOrigin, throttled } from "@/lib/server/http";
import { shop } from "@/lib/server/shop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json(403, { error: "forbidden-origin" });
  const b = await body(req);
  if (!b) return json(400, { error: "bad-request" });
  if (throttled(req, "returns")) return json(429, { error: "slow-down" });
  const lines = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]).slice(0, 100).map((l) => ({ lineIndex: Number(l?.lineIndex), qty: Number(l?.qty) })) : [];
  const s = await shop();
  const { value: settings } = await s.config.settings();
  const r = await s.returns(settings).request({
    orderNumber: String(b.number ?? "").slice(0, 64),
    email: String(b.email ?? "").slice(0, 254),
    lines,
    reason: String(b.reason ?? "").slice(0, 200),
    ...(typeof b.note === "string" ? { note: b.note.slice(0, 2000) } : {}),
  });
  return r.ok ? json(200, { return: { id: r.ret.id, status: r.ret.status } }) : json(r.code === "not-found" ? 404 : 422, { error: r.code });
}
