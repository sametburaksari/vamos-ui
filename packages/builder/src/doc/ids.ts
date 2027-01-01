// Block ids for new nodes. Matches `BlockIdSchema` (/^[A-Za-z0-9_-]{4,64}$/).

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** A fresh block id: `b_` + 10 random base62 characters (~59 bits). */
export function newBlockId(prefix = "b"): string {
  let out = "";
  while (out.length < 10) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      // 248 = 62 * 4: larger bytes are skipped so every character is equally likely.
      if (b < 248 && out.length < 10) out += ALPHABET[b % 62];
    }
  }
  return `${prefix}_${out}`;
}

export const BLOCK_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

export const isBlockId = (id: unknown): id is string => typeof id === "string" && BLOCK_ID_RE.test(id);
