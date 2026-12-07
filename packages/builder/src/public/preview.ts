// Signed draft-preview tokens: `base64url(payload).base64url(HMAC-SHA256(secret, payload))`.
// Stateless, so the public site can verify them without a session (share a preview link).

import { base64url, fromBase64url, hmacSha256, timingSafeEqual } from "../crypto";

export interface PreviewClaims {
  /** Page id. */
  p: string;
  /** Expiry, seconds since epoch. */
  e: number;
}

function assertSecret(secret: string): void {
  if (typeof secret !== "string" || secret.length < 32) throw new TypeError("preview: the secret must be at least 32 characters");
}

export async function createPreviewToken(secret: string, pageId: string, opts: { ttlSeconds?: number; now?: Date } = {}): Promise<string> {
  assertSecret(secret);
  const claims: PreviewClaims = { p: pageId, e: Math.floor((opts.now ?? new Date()).getTime() / 1000) + (opts.ttlSeconds ?? 3600) };
  const payload = base64url(new TextEncoder().encode(JSON.stringify(claims)));
  return `${payload}.${base64url(await hmacSha256(secret, `preview.${payload}`))}`;
}

/** The page id when the token is authentic and not expired, else null. */
export async function verifyPreviewToken(secret: string, token: string | null | undefined, opts: { now?: Date } = {}): Promise<string | null> {
  assertSecret(secret);
  if (!token || token.length > 1000) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = base64url(await hmacSha256(secret, `preview.${payload}`));
  if (!timingSafeEqual(expected, sig)) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(payload))) as PreviewClaims;
    if (typeof claims.p !== "string" || typeof claims.e !== "number") return null;
    if (claims.e * 1000 <= (opts.now ?? new Date()).getTime()) return null;
    return claims.p;
  } catch {
    return null;
  }
}
