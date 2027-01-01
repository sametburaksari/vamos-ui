/**
 * One error type for every provider integration (ported from vMarketing's `AdapterError`, without
 * its engine coupling). `code` is stable and safe to branch on; `message` never contains
 * credentials. Web-standard, React-free.
 */

export type IntegrationErrorCode =
  | "config"
  | "auth_invalid"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "rate_limited"
  | "timeout"
  | "upstream"
  | "unknown";

export class IntegrationError extends Error {
  readonly code: IntegrationErrorCode;
  /** "qnb-earsiv", "trendyol", "hepsiburada", "geliver". */
  readonly provider: string;
  readonly status?: number;
  /** The provider's own error code (QNB "AE00999", Geliver "E1003" …). */
  readonly providerCode?: string;
  /** True when the same call may succeed later (rate limits, timeouts, 5xx). */
  readonly retryable: boolean;

  constructor(code: IntegrationErrorCode, message: string, opts: { provider: string; status?: number; providerCode?: string; retryable?: boolean }) {
    super(message);
    this.name = "IntegrationError";
    this.code = code;
    this.provider = opts.provider;
    if (opts.status !== undefined) this.status = opts.status;
    if (opts.providerCode !== undefined) this.providerCode = opts.providerCode;
    this.retryable = opts.retryable ?? (code === "rate_limited" || code === "timeout" || code === "upstream");
  }
}

export const isIntegrationError = (e: unknown): e is IntegrationError => e instanceof IntegrationError;

/** Maps an HTTP status to an error code (401 auth, 403 forbidden, 404, 400/422 validation, 409, 429, 408/504, 5xx). */
export function codeForStatus(status: number): IntegrationErrorCode {
  if (status === 401) return "auth_invalid";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 400 || status === 422) return "validation";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "upstream";
  return "unknown";
}

/** Replaces every secret (and its Basic-auth base64 form is never logged anyway) with "***". */
export function redact(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("***");
  return out;
}
