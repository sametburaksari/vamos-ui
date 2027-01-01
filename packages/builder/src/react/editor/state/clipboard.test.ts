import { describe, expect, it } from "vitest";
import { sampleDoc } from "../../../test-fixtures";
import { CLIPBOARD_STORAGE_KEY, parseBlocks, readClipboard, serializeBlocks, writeClipboard } from "./clipboard";

let n = 0;
const newId = () => `b_c${String(++n).padStart(4, "0")}`;

describe("clipboard", () => {
  const doc = sampleDoc();
  const cols = doc.blocks[2]!;

  it("round-trips with fresh ids for every node", () => {
    const nodes = parseBlocks(serializeBlocks([cols]), doc, newId)!;
    expect(nodes).toHaveLength(1);
    const ids: string[] = [];
    const walk = (x: (typeof nodes)[number]) => {
      ids.push(x.id);
      Object.values(x.slots ?? {}).flat().forEach(walk);
    };
    walk(nodes[0]!);
    expect(ids).toHaveLength(4);
    expect(ids.every((id) => id.startsWith("b_c"))).toBe(true);
    expect(nodes[0]!.slots!.items![0]!.slots!.items![0]!.props).toEqual({ body: "Left" });
  });

  it("drops anchors already used on the target page", () => {
    const withAnchor = { ...doc, blocks: [{ ...doc.blocks[0]!, anchor: "top" }] };
    const nodes = parseBlocks(serializeBlocks([{ id: "b_any001", type: "hero", anchor: "top" }, { id: "b_any002", type: "hero", anchor: "menu" }]), withAnchor, newId)!;
    expect(nodes[0]!.anchor).toBeUndefined();
    expect(nodes[1]!.anchor).toBe("menu");
  });

  it("rejects anything that is not a block copy", () => {
    expect(parseBlocks(null)).toBeNull();
    expect(parseBlocks("hello")).toBeNull();
    expect(parseBlocks(JSON.stringify({ $vamos: "blocks", v: 1, nodes: [] }))).toBeNull();
    expect(parseBlocks(JSON.stringify({ $vamos: "blocks", v: 1, nodes: [{ id: "x", type: "hero" }] }))).toBeNull(); // bad id
  });

  it("writes to clipboard and storage, reads with a storage fallback", async () => {
    const store = new Map<string, string>();
    const storage = { setItem: (k: string, v: string) => void store.set(k, v), getItem: (k: string) => store.get(k) ?? null };
    let sys = "";
    await writeClipboard([cols], { clipboard: { writeText: async (t: string) => void (sys = t) }, storage });
    expect(sys).toBe(store.get(CLIPBOARD_STORAGE_KEY));
    expect(await readClipboard({ clipboard: { readText: async () => sys }, storage })).toBe(sys);
    expect(await readClipboard({ clipboard: { readText: async () => { throw new Error("denied"); } }, storage })).toBe(sys);
    expect(await readClipboard({ clipboard: { readText: async () => "plain text" }, storage })).toBe(sys);
    await expect(writeClipboard([cols], { clipboard: { writeText: async () => { throw new Error("denied"); } } })).resolves.toBeUndefined();
  });
});
