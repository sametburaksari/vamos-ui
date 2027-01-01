// One error type for repositories, auth and the admin API. The API turns it into
// `{ error: { code, message, issues? } }` with the matching HTTP status.

export const ERROR_STATUS = {
  bad_request: 400,
  validation_failed: 400,
  invalid_token: 400,
  unauthorized: 401,
  forbidden: 403,
  csrf: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  slug_taken: 409,
  email_taken: 409,
  setup_done: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ErrorIssue {
  path: string;
  message: string;
  code?: string;
}

export class BuilderError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly issues?: ErrorIssue[],
    /** Extra response headers (Retry-After). */
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "BuilderError";
    this.status = ERROR_STATUS[code];
  }
}

export const isBuilderError = (e: unknown): e is BuilderError => e instanceof BuilderError;

/** zod issues → ErrorIssue[] */
export function zodIssues(issues: readonly { path: readonly PropertyKey[]; message: string; code?: string }[]): ErrorIssue[] {
  return issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message, ...(i.code ? { code: i.code } : {}) }));
}

/** Parses with a zod schema or throws `validation_failed`. */
export function parseOrThrow<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string; code?: string }[] } } }, value: unknown, message = "Some fields are not valid."): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new BuilderError("validation_failed", message, zodIssues(r.error.issues));
  return r.data;
}
