// Cookies and CSRF checks for the admin API (Web Request/Response only).

export const CSRF_HEADER = "x-vamos-csrf";

export interface CookieOptions {
  maxAge?: number;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: "Lax" | "Strict" | "None";
}

export function serializeCookie(name: string, value: string, o: CookieOptions = {}): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${o.path ?? "/"}`];
  if (o.maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(o.maxAge))}`);
  if (o.httpOnly ?? true) parts.push("HttpOnly");
  if (o.secure) parts.push("Secure");
  parts.push(`SameSite=${o.sameSite ?? "Lax"}`);
  return parts.join("; ");
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || k in out) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ignore malformed */
    }
  }
  return out;
}

/** `__Host-` cookies must be Secure with Path=/ — used on https; plain name on http (local dev). */
export function sessionCookieName(secure: boolean, base = "vamos_admin"): string {
  return secure ? `__Host-${base}` : base;
}

export type CsrfResult = { ok: true } | { ok: false; reason: string };

/**
 * Cross-site request checks for state-changing requests:
 * 1. `Sec-Fetch-Site` (sent by modern browsers) must be same-origin (or `none` = typed by the user);
 * 2. `Origin`, when present, must be the request origin or an allowed origin;
 * 3. the custom header must be present: a cross-site form cannot set it, and a cross-site fetch
 *    with it needs a CORS preflight this API never grants.
 */
export function checkCsrf(req: Request, allowedOrigins: readonly string[] = []): CsrfResult {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return { ok: true };
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return { ok: false, reason: `Sec-Fetch-Site: ${site}` };
  const origin = req.headers.get("origin");
  if (origin) {
    const own = new URL(req.url).origin;
    if (origin !== own && !allowedOrigins.includes(origin)) return { ok: false, reason: `Origin ${origin} is not allowed` };
  }
  if (req.headers.get(CSRF_HEADER) !== "1") return { ok: false, reason: `missing ${CSRF_HEADER} header` };
  return { ok: true };
}

/** Client IP from common proxy headers (configure `trustProxy` only behind a proxy you control). */
export function clientIp(req: Request, trustProxy: boolean): string {
  if (!trustProxy) return "unknown";
  const h = req.headers;
  return (h.get("cf-connecting-ip") ?? h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim().slice(0, 64);
}
