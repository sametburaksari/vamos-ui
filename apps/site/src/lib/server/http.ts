// Small helpers for the store's public JSON endpoints.
export const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

/** Same-origin check for browser POSTs (the store's public forms). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  return !origin || origin === new URL(req.url).origin || origin === process.env.SITE_URL?.replace(/\/+$/, "");
}

export async function body(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = (await req.json()) as unknown;
    return b && typeof b === "object" ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A few lookups per minute per IP + key (order numbers are guessable only together with the email). */
const hits = new Map<string, number[]>();
export function throttled(req: Request, key: string, max = 10, windowMs = 60_000): boolean {
  const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").trim();
  const k = `${ip}|${key}`;
  const now = Date.now();
  const list = (hits.get(k) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(k, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}
