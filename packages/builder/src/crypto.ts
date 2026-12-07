// WebCrypto helpers (Node 22+, edge runtimes, Deno, Bun). No Node-only APIs.

const enc = new TextEncoder();

export type BytesLike = string | Uint8Array | ArrayBuffer;

export function toBytes(data: BytesLike): Uint8Array<ArrayBuffer> {
  if (typeof data === "string") return enc.encode(data) as Uint8Array<ArrayBuffer>;
  if (data instanceof Uint8Array) return new Uint8Array(data) as Uint8Array<ArrayBuffer>;
  return new Uint8Array(data);
}

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u) s += b.toString(16).padStart(2, "0");
  return s;
}

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of u) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

export async function sha256(data: BytesLike): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", toBytes(data)));
}

export async function sha256Hex(data: BytesLike): Promise<string> {
  return toHex(await sha256(data));
}

export async function hmacSha256(key: BytesLike, data: BytesLike): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", toBytes(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, toBytes(data)));
}

/** Cryptographically random token, base64url (default 32 bytes = 256 bits). */
export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Constant-time comparison for equal-length secrets. */
export function timingSafeEqual(a: Uint8Array | string, b: Uint8Array | string): boolean {
  const x = typeof a === "string" ? enc.encode(a) : a;
  const y = typeof b === "string" ? enc.encode(b) : b;
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
