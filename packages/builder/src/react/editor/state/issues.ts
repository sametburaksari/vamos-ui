// The issues panel: structural validation (builder `validateDoc`, the same rules the server
// applies on publish) plus the kit's content lint (`lintPage`), merged into one list.

import { lintPage } from "@vamos-ui/react/blocks/schema";
import type { BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { getNodeAtPath, validateDoc, type NodePath } from "../../../doc/ops";

export interface EditorIssue {
  key: string;
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  nodeId?: string;
  blockType?: string;
  locale?: string;
  /** "publish" = blocks publishing; "lint" = advice. */
  source: "publish" | "lint";
}

/** Finds the closest node id for an issue path like `blocks.0.slots.items.2.props.title`. */
export function nodeIdForPath(doc: VamosDoc, path: string): string | undefined {
  const parts: NodePath = path.split(".").filter(Boolean).map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  for (let n = parts.length; n > 0; n--) {
    const node = getNodeAtPath(doc, parts.slice(0, n));
    if (node) return node.id;
  }
  return undefined;
}

export function collectIssues(doc: VamosDoc, registry: BlockRegistry, locales?: readonly string[]): EditorIssue[] {
  const out: EditorIssue[] = [];
  const seen = new Set<string>();
  const push = (i: Omit<EditorIssue, "key">) => {
    const key = `${i.source}|${i.code}|${i.nodeId ?? ""}|${i.locale ?? ""}|${i.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, ...i });
  };
  for (const i of validateDoc(doc, registry).issues) {
    push({ severity: "error", code: i.code, message: i.message, nodeId: i.nodeId ?? nodeIdForPath(doc, i.path), source: "publish" });
  }
  let report: ReturnType<typeof lintPage> | null = null;
  try {
    report = lintPage(doc, registry, locales?.length ? { locales: [...locales] } : {});
  } catch {
    report = null;
  }
  for (const i of report?.issues ?? []) {
    push({ severity: i.severity === "error" ? "error" : i.severity === "warning" ? "warning" : "info", code: i.code, message: i.message, nodeId: i.blockId, blockType: i.blockType, locale: i.locale, source: "lint" });
  }
  const rank = { error: 0, warning: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/** Issues that came back from a rejected publish (`AdminApiError.issues`). */
export function issuesFromApi(doc: VamosDoc, issues: readonly { path?: string; message: string; code?: string }[] | undefined): EditorIssue[] {
  return (issues ?? []).map((i, n) => ({
    key: `api|${n}|${i.path ?? ""}`,
    severity: "error" as const,
    code: i.code ?? "invalid",
    message: i.message,
    nodeId: i.path ? nodeIdForPath(doc, i.path) : undefined,
    source: "publish" as const,
  }));
}
