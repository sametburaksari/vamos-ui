// POST { number, email } → the public view of an order (no internal notes).
import { body, json, sameOrigin, throttled } from "@/lib/server/http";
import { shop } from "@/lib/server/shop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json(403, { error: "forbidden-origin" });
  const b = await body(req);
  const number = typeof b?.number === "string" ? b.number.trim().slice(0, 64) : "";
  const email = typeof b?.email === "string" ? b.email.trim().slice(0, 254) : "";
  if (!number || !email) return json(422, { error: "missing" });
  if (throttled(req, "order")) return json(429, { error: "slow-down" });
  const view = await (await shop()).orders.lookup(number, email);
  return view ? json(200, { order: view }) : json(404, { error: "not-found" });
}
