// Shared pieces of the adapters (not part of the public API): key ranges in byte order, the packed
// record format used by the key-value backends (Upstash, Workers KV) and argument checks.
import { byteCompare } from "./memory";
import { decodeCursor, type ListOptions } from "./types";

export interface Bound {
  key: string;
  inclusive: boolean;
}

export interface KeyRange {
  /** Lowest key (absent = from the start). */
  lower?: Bound;
  /** Upper limit, always exclusive (absent = to the end). */
  upper?: string;
}

/**
 * Smallest string that sorts (in UTF-8 byte order) after every string starting with `prefix`:
 * the last code point incremented, so `key >= prefix AND key < successor` selects the prefix
 * without LIKE and its wildcards. Undefined when no such string exists (prefix of U+10FFFF only).
 */
export function prefixSuccessor(prefix: string): string | undefined {
  const cps = Array.from(prefix);
  while (cps.length > 0) {
    const last = cps.pop()!.codePointAt(0)!;
    if (last < 0x10ffff) {
      // Skip the surrogate block: UTF-8 cannot encode it, and U+E000 is the next encodable code point.
      const next = last + 1 >= 0xd800 && last + 1 <= 0xdfff ? 0xe000 : last + 1;
      return cps.join("") + String.fromCodePoint(next);
    }
  }
  return undefined;
}

/** Folds prefix/start/end and the cursor into one lower and one upper bound. */
export function keyRange(o: ListOptions): KeyRange {
  const lowers: Bound[] = [];
  const uppers: string[] = [];
  if (o.prefix) {
    lowers.push({ key: o.prefix, inclusive: true });
    const succ = prefixSuccessor(o.prefix);
    if (succ !== undefined) uppers.push(succ);
  }
  if (o.start !== undefined) lowers.push({ key: o.start, inclusive: true });
  if (o.end !== undefined) uppers.push(o.end);
  if (o.cursor) {
    const after = decodeCursor(o.cursor);
    if (o.reverse) uppers.push(after);
    else lowers.push({ key: after, inclusive: false });
  }
  let lower: Bound | undefined;
  for (const b of lowers) {
    if (!lower) lower = b;
    else {
      const c = byteCompare(b.key, lower.key);
      if (c > 0 || (c === 0 && !b.inclusive)) lower = b;
    }
  }
  let upper: string | undefined;
  for (const u of uppers) if (upper === undefined || byteCompare(u, upper) < 0) upper = u;
  return { lower, upper };
}

/** True when `key` falls inside the range. */
export function inRange(key: string, r: KeyRange): boolean {
  if (r.lower) {
    const c = byteCompare(key, r.lower.key);
    if (c < 0 || (c === 0 && !r.lower.inclusive)) return false;
  }
  return r.upper === undefined || byteCompare(key, r.upper) < 0;
}

/** `ifVersion` must be a non-negative integer when given. */
export function assertIfVersion(v: number | undefined): void {
  if (v !== undefined && (!Number.isInteger(v) || v < 0)) throw new TypeError(`data: ifVersion must be a non-negative integer, got ${String(v)}`);
}

export function toJson(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new TypeError("data: value must be JSON-serializable");
  return json;
}

/** Packed record for key-value backends: `<version>|<updatedAt>|<json>`. */
export function packRecord(version: number, updatedAt: string, json: string): string {
  return `${version}|${updatedAt}|${json}`;
}

export function unpackRecord(packed: string): { version: number; updatedAt: string; json: string } {
  const a = packed.indexOf("|");
  const b = packed.indexOf("|", a + 1);
  if (a < 1 || b < 0) throw new Error("data: corrupt record");
  return { version: Number(packed.slice(0, a)), updatedAt: packed.slice(a + 1, b), json: packed.slice(b + 1) };
}
