// DataStore collection names used by the builder. Wrap the store with `namespaced(store, "site1_")`
// to host several sites in one database.

export const COLLECTIONS = {
  meta: "builder_meta",
  settings: "builder_settings",
  pages: "builder_pages",
  /** `${locale}|/${slug}` → { pageId } (uniqueness per locale). */
  pageSlugs: "builder_page_slugs",
  /** `${pageId}/${time}_${rand}` → PageRevision. */
  revisions: "builder_revisions",
  /** `${publishAt}|${pageId}` → { pageId } (due scheduled publishes sort first). */
  schedule: "builder_schedule",
  library: "builder_library",
  menus: "builder_menus",
  /** normalized `from` path → Redirect. */
  redirects: "builder_redirects",
  media: "builder_media",
  /** `${time}_${rand}` → AuditEntry. */
  audit: "builder_audit",
  users: "builder_users",
  /** lower-cased email → { userId }. */
  userEmails: "builder_user_emails",
  /** sha256(token) → Session. */
  sessions: "builder_sessions",
  /** sha256(token) → reset / invite token. */
  tokens: "builder_tokens",
  throttle: "builder_throttle",
} as const;

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

/** Sortable time-first key with a random tail. */
export function timeKey(at: Date): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${at.toISOString()}_${rand}`;
}
