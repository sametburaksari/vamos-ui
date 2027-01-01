// Request/Response helpers for the admin API: JSON bodies with size limits, error responses,
// path patterns. Web-standard only.

import { BuilderError, isBuilderError, zodIssues, type ErrorIssue } from "../errors";
import type { z } from "@vamos-ui/react/blocks/schema";

export const API_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" } as const;

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(API_HEADERS)) if (!headers.has(k)) headers.set(k, v);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(data === undefined ? null : JSON.stringify(data), { ...init, status: init.status ?? (data === undefined ? 204 : 200), headers });
}

export interface ErrorBody {
  error: { code: string; message: string; issues?: ErrorIssue[] };
}

export function errorResponse(e: unknown, onError?: (e: unknown) => void): Response {
  if (isBuilderError(e)) {
    const body: ErrorBody = { error: { code: e.code, message: e.message, ...(e.issues?.length ? { issues: e.issues } : {}) } };
    return json(body, { status: e.status, headers: e.headers });
  }
  onError?.(e);
  return json({ error: { code: "internal", message: "Something went wrong on the server." } } satisfies ErrorBody, { status: 500 });
}

/** Reads a JSON body (Content-Type must be JSON, size-limited) and validates it with zod when given. */
export async function readJson<T = unknown>(req: Request, schema?: z.ZodType<T>, maxBytes = 2_500_000): Promise<T> {
  const type = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) throw new BuilderError("unsupported_media_type", "Send JSON (Content-Type: application/json).");
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new BuilderError("payload_too_large", "The request body is too large.");
  const text = await readTextLimited(req, maxBytes);
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new BuilderError("bad_request", "The request body is not valid JSON.");
  }
  if (!schema) return data as T;
  const r = schema.safeParse(data);
  if (!r.success) throw new BuilderError("validation_failed", "Some fields are not valid.", zodIssues(r.error.issues));
  return r.data;
}

async function readTextLimited(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BuilderError("payload_too_large", "The request body is too large.");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export interface CompiledPath {
  pattern: string;
  re: RegExp;
  keys: string[];
}

/** `/pages/:id/revisions/:rev` → RegExp with named params (one segment each). */
export function compilePath(pattern: string): CompiledPath {
  const keys: string[] = [];
  const src = pattern
    .split("/")
    .map((seg) => {
      if (seg.startsWith(":")) {
        keys.push(seg.slice(1));
        return "([^/]+)";
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { pattern, re: new RegExp(`^${src}/?$`), keys };
}

export function matchPath(c: CompiledPath, path: string): Record<string, string> | null {
  const m = c.re.exec(path);
  if (!m) return null;
  const params: Record<string, string> = {};
  c.keys.forEach((k, i) => {
    try {
      params[k] = decodeURIComponent(m[i + 1]!);
    } catch {
      params[k] = m[i + 1]!;
    }
  });
  return params;
}
