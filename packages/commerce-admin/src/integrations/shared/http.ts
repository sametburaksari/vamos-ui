/**
 * HTTP helpers shared by the integrations: a fetch wrapper that retries 429/5xx and network errors
 * with backoff (a slimmed port of vMarketing's governed fetch, without its token bucket), Basic
 * auth, UTF-8 base64 and a JSON request helper. Web-standard only (fetch, btoa/atob, TextEncoder).
 */
import { IntegrationError, codeForStatus, redact } from "./errors";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export type Sleep = (ms: number) => Promise<void>;

export const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export interface RetryOptions {
  /** Extra attempts after the first. Default 3. */
  retries?: number;
  /** First backoff; doubles per attempt (with jitter). Default 500 ms. */
  baseDelayMs?: number;
  /** Cap for one wait, including Retry-After. Default 30 s. */
  maxDelayMs?: number;
  /** Per-request timeout. Default 60 s. */
  timeoutMs?: number;
  sleep?: Sleep;
}

const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504]);

/** Wraps a fetch so 408/429/5xx answers and network failures are retried; other answers pass through. */
export function retryingFetch(base: FetchLike, opts: RetryOptions = {}): FetchLike {
  const retries = Math.max(0, opts.retries ?? 3);
  const baseDelay = opts.baseDelayMs ?? 500;
  const maxDelay = opts.maxDelayMs ?? 30_000;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const sleep = opts.sleep ?? defaultSleep;
  return async (input, init = {}) => {
    for (let attempt = 0; ; attempt++) {
      const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
      let response: Response | null = null;
      let failure: unknown = null;
      try {
        response = await base(input, { ...init, signal });
      } catch (e) {
        if (init.signal?.aborted) throw e;
        failure = e;
      }
      const retry = failure !== null || (response !== null && RETRY_STATUS.has(response.status));
      if (!retry || attempt >= retries) {
        if (response) return response;
        throw failure;
      }
      const after = response ? Number.parseFloat(response.headers.get("retry-after") ?? "") : Number.NaN;
      const backoff = Number.isFinite(after) && after >= 0 ? after * 1000 : baseDelay * 2 ** attempt * (0.75 + Math.random() * 0.5);
      await response?.body?.cancel().catch(() => undefined);
      await sleep(Math.min(maxDelay, backoff));
    }
  };
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const utf8ToBase64 = (text: string) => bytesToBase64(enc.encode(text));
export const base64ToUtf8 = (b64: string) => dec.decode(base64ToBytes(b64));

export const basicAuth = (user: string, password: string) => `Basic ${utf8ToBase64(`${user}:${password}`)}`;

/** Absolute URL under `base`; undefined/null query values are skipped. */
export function buildUrl(base: string, path: string, query: Readonly<Record<string, string | number | boolean | null | undefined>> = {}): string {
  const url = new URL(path, base);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  return url.toString();
}

export interface JsonRequest {
  fetch: FetchLike;
  provider: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  operation: string;
  /** Strings that must never appear in error messages. */
  secrets?: readonly (string | undefined)[];
  /** Pulls a human message out of the provider's error body. */
  detail?: (body: unknown) => string | null;
  signal?: AbortSignal;
}

/** One JSON call: parsed body (null when empty) or an `IntegrationError` without credentials. */
export async function jsonRequest<T>(r: JsonRequest): Promise<T> {
  const response = await r.fetch(r.url, {
    method: r.method ?? "GET",
    headers: { accept: "application/json", ...(r.body !== undefined ? { "content-type": "application/json" } : {}), ...r.headers },
    ...(r.body !== undefined ? { body: JSON.stringify(r.body) } : {}),
    ...(r.signal ? { signal: r.signal } : {}),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = undefined;
  }
  if (!response.ok) {
    const raw = body ? r.detail?.(body) : null;
    const detail = raw ? `: ${redact(raw, r.secrets ?? []).slice(0, 200)}` : "";
    throw new IntegrationError(codeForStatus(response.status), `${r.provider}: ${r.operation} failed (HTTP ${response.status})${detail}`, { provider: r.provider, status: response.status });
  }
  if (body === undefined) throw new IntegrationError("upstream", `${r.provider}: ${r.operation} returned a non-JSON body`, { provider: r.provider, status: response.status });
  return body as T;
}
