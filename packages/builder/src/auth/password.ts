// Password hashing: PBKDF2-HMAC-SHA256 via WebCrypto (runs on Node, Workers, Deno, Bun).
// Stored as a versioned string so parameters can change without breaking old hashes:
//   $pbkdf2-sha256$v=1$i=310000$<salt base64url>$<hash base64url>
// 310 000 iterations follows the OWASP Password Storage Cheat Sheet for PBKDF2-HMAC-SHA256.

import { base64url, fromBase64url, timingSafeEqual } from "../crypto";

export const DEFAULT_PBKDF2_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const PREFIX = "$pbkdf2-sha256$v=1$";

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as Uint8Array<ArrayBuffer>, iterations }, key, HASH_BYTES * 8);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, opts: { iterations?: number } = {}): Promise<string> {
  const iterations = opts.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 1) throw new TypeError("hashPassword: iterations must be a positive integer");
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, iterations);
  return `${PREFIX}i=${iterations}$${base64url(salt)}$${base64url(hash)}`;
}

interface ParsedHash {
  iterations: number;
  salt: Uint8Array;
  hash: Uint8Array;
}

export function parsePasswordHash(stored: string): ParsedHash | null {
  if (!stored.startsWith(PREFIX)) return null;
  const [iPart, salt, hash] = stored.slice(PREFIX.length).split("$");
  const iterations = Number(/^i=(\d+)$/.exec(iPart ?? "")?.[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10_000_000 || !salt || !hash) return null;
  try {
    return { iterations, salt: fromBase64url(salt), hash: fromBase64url(hash) };
  } catch {
    return null;
  }
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parsePasswordHash(stored);
  if (!parsed) return false;
  const candidate = await derive(password, parsed.salt, parsed.iterations);
  return timingSafeEqual(candidate, parsed.hash);
}

/** True when the hash uses fewer iterations than wanted (re-hash after a successful login). */
export function needsRehash(stored: string, iterations = DEFAULT_PBKDF2_ITERATIONS): boolean {
  const parsed = parsePasswordHash(stored);
  return !parsed || parsed.iterations < iterations;
}

export interface PasswordRules {
  /** Default 10. */
  minLength?: number;
}

/** Returns an error message, or null when the password is acceptable. */
export function checkPassword(password: string, rules: PasswordRules = {}, context: string[] = []): string | null {
  const min = rules.minLength ?? 10;
  if (typeof password !== "string" || [...password].length < min) return `Use at least ${min} characters.`;
  if (password.length > 256) return "Use at most 256 characters.";
  if (/^(.)\1+$/.test(password)) return "Avoid repeating one character.";
  const lower = password.toLowerCase();
  for (const c of context) if (c && c.length >= 4 && lower.includes(c.toLowerCase())) return "Do not use your name or email in the password.";
  if (["password12", "1234567890", "qwertyuiop", "password123", "0123456789", "sifre12345", "parola1234"].includes(lower)) return "This password is too common.";
  return null;
}
