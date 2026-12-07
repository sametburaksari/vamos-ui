// Copy / paste of blocks between pages: a small JSON envelope on the system clipboard, plus a
// localStorage copy so pasting still works where the browser refuses clipboard reads.

import { BlockNodeSchema, z } from "@vamos-ui/react/blocks/schema";
import type { BlockNode, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { cloneWithFreshIds, walkDoc } from "../../../doc/ops";
import { newBlockId } from "../../../doc/ids";

export const CLIPBOARD_MIME = "application/x-vamos-blocks+json";
export const CLIPBOARD_STORAGE_KEY = "vamos-builder:clipboard";

const EnvelopeSchema = z.object({ $vamos: z.literal("blocks"), v: z.literal(1), nodes: z.array(BlockNodeSchema).min(1).max(200) });

/** The clipboard text for `nodes`. */
export function serializeBlocks(nodes: readonly BlockNode[]): string {
  return JSON.stringify({ $vamos: "blocks", v: 1, nodes });
}

/**
 * Parses clipboard text into nodes ready to insert into `doc`: fresh ids everywhere, anchors that
 * already exist on the page dropped. Returns null for anything that is not a Vamos block copy.
 */
export function parseBlocks(text: string | null | undefined, doc?: VamosDoc, newId: () => string = newBlockId): BlockNode[] | null {
  if (!text || text.length > 2_000_000) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = EnvelopeSchema.safeParse(data);
  if (!parsed.success) return null;
  const taken = new Set<string>();
  if (doc) walkDoc(doc, ({ node }) => void (node.anchor && taken.add(node.anchor)));
  return parsed.data.nodes.map((n) => {
    const copy = cloneWithFreshIds(n, newId);
    const strip = (x: BlockNode) => {
      if (x.anchor && taken.has(x.anchor)) delete x.anchor;
      else if (x.anchor) taken.add(x.anchor);
      for (const list of Object.values(x.slots ?? {})) list.forEach(strip);
    };
    strip(copy);
    return copy;
  });
}

/** Best-effort write to the system clipboard and the local fallback. */
export async function writeClipboard(nodes: readonly BlockNode[], env: { clipboard?: Pick<Clipboard, "writeText">; storage?: Pick<Storage, "setItem"> } = {}): Promise<void> {
  const text = serializeBlocks(nodes);
  try {
    env.storage?.setItem(CLIPBOARD_STORAGE_KEY, text);
  } catch {
    /* quota / private mode */
  }
  try {
    await env.clipboard?.writeText(text);
  } catch {
    /* permission denied: the storage copy still works */
  }
}

/** Reads the system clipboard, falling back to the local copy. */
export async function readClipboard(env: { clipboard?: Pick<Clipboard, "readText">; storage?: Pick<Storage, "getItem"> } = {}): Promise<string | null> {
  try {
    const t = await env.clipboard?.readText();
    if (t && t.includes('"$vamos"')) return t;
  } catch {
    /* permission denied */
  }
  try {
    return env.storage?.getItem(CLIPBOARD_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}
