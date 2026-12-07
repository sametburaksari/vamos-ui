// Users, sessions, first-run setup, login throttling, password reset and invites over DataStore.
// Secrets are never stored in clear: session, reset and invite tokens are kept as SHA-256 hashes,
// passwords as PBKDF2 hashes.

import { isConflict, listAll, newId, updateRecord, type DataStore } from "@vamos-ui/react/data";
import { z } from "@vamos-ui/react/blocks/schema";
import { BuilderError, parseOrThrow } from "../errors";
import { randomToken, sha256Hex } from "../crypto";
import { fill, messagesFor } from "../i18n";
import { COLLECTIONS as C, systemClock, type Clock } from "../repo/collections";
import { checkPassword, DEFAULT_PBKDF2_ITERATIONS, hashPassword, needsRehash, verifyPassword, type PasswordRules } from "./password";
import { assignableRoles, isRole, ROLES, type Role } from "./roles";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: "active" | "invited" | "disabled";
  passwordHash?: string;
  /** Bumped to sign out every session of the user. */
  sessionEpoch: number;
  /** Preferred UI/email language. */
  locale?: string;
  createdAt: string;
  lastLoginAt?: string;
  invitedBy?: string;
}

export type PublicUser = Omit<User, "passwordHash" | "sessionEpoch">;

export interface Session {
  userId: string;
  epoch: number;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  ip?: string;
  userAgent?: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Sends email (SMTP, Resend, Postmark…). The builder never talks to a mail provider itself. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export interface ThrottlePolicy {
  /** Failures per IP + email before a lock. Default 5. */
  maxFailures?: number;
  /** Failures per IP (all emails) before a lock. Default 30. */
  maxFailuresPerIp?: number;
  /** Window and lock duration. Default 15 min. */
  windowMs?: number;
}

export interface AuthOptions {
  store: DataStore;
  mailer?: Mailer;
  now?: Clock;
  /** PBKDF2 iterations for new hashes. Default 310 000 (lower only in tests). */
  iterations?: number;
  /** Rolling session lifetime. Default 14 days. */
  sessionTtlMs?: number;
  /** A used session is extended at most this often. Default 1 h. */
  sessionRefreshMs?: number;
  /** Reset links live 1 h, invites 7 days by default. */
  resetTtlMs?: number;
  inviteTtlMs?: number;
  throttle?: ThrottlePolicy;
  password?: PasswordRules;
  /**
   * When set, first-run setup requires this secret (e.g. an env var shown in the deploy log), so
   * nobody else can claim a freshly deployed site.
   */
  setupToken?: string;
}

const EmailSchema = z.email().max(254).transform((e) => e.trim().toLowerCase());
const NameSchema = z.string().trim().min(1).max(120);

const publicUser = ({ passwordHash: _p, sessionEpoch: _e, ...u }: User): PublicUser => u;

export type Auth = ReturnType<typeof createAuth>;

export function createAuth(opts: AuthOptions) {
  const { store, mailer } = opts;
  const now = opts.now ?? systemClock;
  const iterations = opts.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const ttl = opts.sessionTtlMs ?? 14 * 24 * 3600_000;
  const refreshEvery = opts.sessionRefreshMs ?? 3600_000;
  const resetTtl = opts.resetTtlMs ?? 3600_000;
  const inviteTtl = opts.inviteTtlMs ?? 7 * 24 * 3600_000;
  const maxFailures = opts.throttle?.maxFailures ?? 5;
  const maxPerIp = opts.throttle?.maxFailuresPerIp ?? 30;
  const windowMs = opts.throttle?.windowMs ?? 15 * 60_000;

  // Verifying against a dummy hash for unknown emails keeps response times uniform.
  let dummy: Promise<string> | undefined;
  const dummyHash = () => (dummy ??= hashPassword(randomToken(), { iterations }));

  async function userById(id: string): Promise<{ user: User; version: number } | null> {
    const rec = await store.get<User>(C.users, id);
    return rec ? { user: rec.value, version: rec.version } : null;
  }

  async function userByEmail(email: string): Promise<{ user: User; version: number } | null> {
    const idx = await store.get<{ userId: string }>(C.userEmails, email.trim().toLowerCase());
    return idx ? userById(idx.value.userId) : null;
  }

  async function saveUser(user: User, version: number): Promise<User> {
    try {
      await store.put(C.users, user.id, user, { ifVersion: version });
      return user;
    } catch (e) {
      if (isConflict(e)) throw new BuilderError("conflict", "This user was changed at the same time. Try again.");
      throw e;
    }
  }

  async function createUser(input: { email: string; name: string; role: Role; status: User["status"]; passwordHash?: string; invitedBy?: string; locale?: string }): Promise<User> {
    const user: User = { id: newId("usr"), email: input.email, name: input.name, role: input.role, status: input.status, sessionEpoch: 0, createdAt: now().toISOString(), ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}), ...(input.invitedBy ? { invitedBy: input.invitedBy } : {}), ...(input.locale ? { locale: input.locale } : {}) };
    try {
      await store.put(C.userEmails, user.email, { userId: user.id }, { ifVersion: 0 });
    } catch (e) {
      if (isConflict(e)) throw new BuilderError("email_taken", "A user with this email already exists.", [{ path: "email", message: "Already used." }]);
      throw e;
    }
    await store.put(C.users, user.id, user, { ifVersion: 0 });
    return user;
  }

  function passwordOrThrow(password: unknown, context: string[]): string {
    const problem = checkPassword(String(password ?? ""), opts.password, context);
    if (problem) throw new BuilderError("validation_failed", problem, [{ path: "password", message: problem }]);
    return String(password);
  }

  async function newSession(user: User, meta: { ip?: string; userAgent?: string }): Promise<string> {
    const token = randomToken(32);
    const at = now();
    const session: Session = { userId: user.id, epoch: user.sessionEpoch, createdAt: at.toISOString(), lastSeenAt: at.toISOString(), expiresAt: new Date(at.getTime() + ttl).toISOString(), ...(meta.ip ? { ip: meta.ip } : {}), ...(meta.userAgent ? { userAgent: meta.userAgent.slice(0, 200) } : {}) };
    await store.put(C.sessions, await sha256Hex(token), session);
    return token;
  }

  // ---- throttling --------------------------------------------------------------------------

  interface Counter {
    failures: number;
    windowStart: number;
    lockedUntil?: number;
  }
  const keyPair = (ip: string, email: string) => [`login|${ip}|${email}`, ip !== "unknown" ? `ip|${ip}` : null] as const;

  async function assertNotLocked(ip: string, email: string): Promise<void> {
    const t = now().getTime();
    for (const key of keyPair(ip, email)) {
      if (!key) continue;
      const c = (await store.get<Counter>(C.throttle, key))?.value;
      if (c?.lockedUntil && c.lockedUntil > t) {
        const retry = Math.ceil((c.lockedUntil - t) / 1000);
        throw new BuilderError("rate_limited", "Too many failed sign-in attempts. Try again later.", undefined, { "retry-after": String(retry) });
      }
    }
  }

  async function recordFailure(ip: string, email: string): Promise<void> {
    const t = now().getTime();
    const [pairKey, ipKey] = keyPair(ip, email);
    for (const [key, limit] of [[pairKey, maxFailures], [ipKey, maxPerIp]] as const) {
      if (!key) continue;
      await updateRecord<Counter>(store, C.throttle, key, (c) => {
        const fresh = !c || t - c.windowStart > windowMs;
        const failures = (fresh ? 0 : c.failures) + 1;
        return { failures, windowStart: fresh ? t : c!.windowStart, ...(failures >= limit ? { lockedUntil: t + windowMs } : {}) };
      });
    }
  }

  // ---- token helpers (reset / invite) --------------------------------------------------------

  interface StoredToken {
    kind: "reset" | "invite";
    userId: string;
    expiresAt: string;
  }

  async function issueToken(kind: StoredToken["kind"], userId: string, life: number): Promise<string> {
    const token = randomToken(32);
    await store.put<StoredToken>(C.tokens, await sha256Hex(token), { kind, userId, expiresAt: new Date(now().getTime() + life).toISOString() });
    return token;
  }

  /** Single use: the record is deleted with compare-and-set, so two requests cannot both use it. */
  async function consumeToken(kind: StoredToken["kind"], token: string): Promise<StoredToken> {
    if (typeof token !== "string" || token.length < 20 || token.length > 200) throw new BuilderError("invalid_token", "This link is invalid or has expired.");
    const key = await sha256Hex(token);
    const rec = await store.get<StoredToken>(C.tokens, key);
    if (!rec || rec.value.kind !== kind) throw new BuilderError("invalid_token", "This link is invalid or has expired.");
    try {
      await store.delete(C.tokens, key, { ifVersion: rec.version });
    } catch (e) {
      if (isConflict(e)) throw new BuilderError("invalid_token", "This link was already used.");
      throw e;
    }
    if (Date.parse(rec.value.expiresAt) <= now().getTime()) throw new BuilderError("invalid_token", "This link has expired.");
    return rec.value;
  }

  async function sendMail(to: User, kind: "reset" | "invite" | "passwordChanged", vars: Record<string, string | number>): Promise<void> {
    if (!mailer) return;
    const t = messagesFor(to.locale).email[kind];
    const all = { name: to.name, ...vars };
    await mailer.send({ to: to.email, subject: fill(t.subject, all), text: fill(t.body, all) });
  }

  // ---- public API --------------------------------------------------------------------------

  const auth = {
    publicUser,

    async setupRequired(): Promise<boolean> {
      return !(await store.get(C.meta, "setup"));
    },

    /** Creates the first owner. Only works while no setup record exists (claimed with CAS). */
    async setup(input: { email: string; name: string; password: string; setupToken?: string; locale?: string }, meta: { ip?: string; userAgent?: string } = {}): Promise<{ user: PublicUser; token: string }> {
      if (opts.setupToken && input.setupToken !== opts.setupToken) throw new BuilderError("forbidden", "The setup code is not correct.");
      const email = parseOrThrow(EmailSchema, input.email, "Enter a valid email address.");
      const name = parseOrThrow(NameSchema, input.name, "Enter your name.");
      const password = passwordOrThrow(input.password, [email.split("@")[0]!, name]);
      try {
        await store.put(C.meta, "setup", { at: now().toISOString() }, { ifVersion: 0 });
      } catch (e) {
        if (isConflict(e)) throw new BuilderError("setup_done", "The site is already set up.");
        throw e;
      }
      const user = await createUser({ email, name, role: "owner", status: "active", passwordHash: await hashPassword(password, { iterations }), ...(input.locale ? { locale: input.locale } : {}) });
      const token = await newSession(user, meta);
      return { user: publicUser(user), token };
    },

    async login(input: { email: string; password: string }, meta: { ip?: string; userAgent?: string } = {}): Promise<{ user: PublicUser; token: string }> {
      const email = String(input.email ?? "").trim().toLowerCase().slice(0, 254);
      const ip = meta.ip ?? "unknown";
      await assertNotLocked(ip, email);
      const found = email ? await userByEmail(email) : null;
      const ok = found?.user.passwordHash ? await verifyPassword(String(input.password ?? ""), found.user.passwordHash) : (await verifyPassword(String(input.password ?? ""), await dummyHash()), false);
      if (!ok || !found || found.user.status !== "active") {
        await recordFailure(ip, email);
        throw new BuilderError("unauthorized", "Email or password is not correct.");
      }
      await store.delete(C.throttle, `login|${ip}|${email}`).catch(() => false);
      let user = found.user;
      const next: User = { ...user, lastLoginAt: now().toISOString() };
      if (needsRehash(user.passwordHash!, iterations)) next.passwordHash = await hashPassword(String(input.password), { iterations });
      user = await saveUser(next, found.version).catch(() => user);
      return { user: publicUser(user), token: await newSession(user, meta) };
    },

    /** Resolves a session token. Returns `refreshed` when the expiry moved (re-send the cookie). */
    async session(token: string | undefined): Promise<{ user: PublicUser; session: Session; refreshed: boolean } | null> {
      if (!token || token.length > 200) return null;
      const key = await sha256Hex(token);
      const rec = await store.get<Session>(C.sessions, key);
      if (!rec) return null;
      const s = rec.value;
      const t = now().getTime();
      if (Date.parse(s.expiresAt) <= t) {
        await store.delete(C.sessions, key).catch(() => false);
        return null;
      }
      const u = await userById(s.userId);
      if (!u || u.user.status !== "active" || u.user.sessionEpoch !== s.epoch) {
        await store.delete(C.sessions, key).catch(() => false);
        return null;
      }
      let session = s;
      let refreshed = false;
      if (t - Date.parse(s.lastSeenAt) >= refreshEvery) {
        session = { ...s, lastSeenAt: new Date(t).toISOString(), expiresAt: new Date(t + ttl).toISOString() };
        await store.put(C.sessions, key, session, { ifVersion: rec.version }).catch(() => undefined);
        refreshed = true;
      }
      return { user: publicUser(u.user), session, refreshed };
    },

    async logout(token: string | undefined): Promise<void> {
      if (token) await store.delete(C.sessions, await sha256Hex(token)).catch(() => false);
    },

    /** Signs the user out everywhere (sessions with an old epoch are rejected and cleaned lazily). */
    async logoutAll(userId: string): Promise<void> {
      const u = await userById(userId);
      if (!u) throw new BuilderError("not_found", "User not found.");
      await saveUser({ ...u.user, sessionEpoch: u.user.sessionEpoch + 1 }, u.version);
    },

    async changePassword(userId: string, current: string, next: string, meta: { ip?: string; userAgent?: string } = {}, vars: { site: string } = { site: "" }): Promise<{ token: string }> {
      const u = await userById(userId);
      if (!u?.user.passwordHash || !(await verifyPassword(String(current ?? ""), u.user.passwordHash))) throw new BuilderError("validation_failed", "The current password is not correct.", [{ path: "current", message: "Not correct." }]);
      const password = passwordOrThrow(next, [u.user.email.split("@")[0]!, u.user.name]);
      const user = await saveUser({ ...u.user, passwordHash: await hashPassword(password, { iterations }), sessionEpoch: u.user.sessionEpoch + 1 }, u.version);
      await sendMail(user, "passwordChanged", { site: vars.site }).catch(() => undefined);
      return { token: await newSession(user, meta) };
    },

    /**
     * Emails a reset link when the address belongs to an active user. Always resolves the same way
     * (no account enumeration); rate-limited per email.
     */
    async requestPasswordReset(emailInput: string, link: (token: string) => string, vars: { site: string }): Promise<void> {
      const email = String(emailInput ?? "").trim().toLowerCase().slice(0, 254);
      if (!email) return;
      const key = `reset|${email}`;
      const t = now().getTime();
      let allowed = true;
      await updateRecord<Counter>(store, C.throttle, key, (c) => {
        const fresh = !c || t - c.windowStart > 3600_000;
        const failures = (fresh ? 0 : c.failures) + 1;
        allowed = failures <= 3;
        return { failures, windowStart: fresh ? t : c!.windowStart };
      });
      if (!allowed) return;
      const found = await userByEmail(email);
      if (!found || found.user.status !== "active") return;
      const token = await issueToken("reset", found.user.id, resetTtl);
      await sendMail(found.user, "reset", { site: vars.site, link: link(token), hours: Math.round(resetTtl / 3600_000) });
    },

    async resetPassword(token: string, password: string): Promise<PublicUser> {
      const t = await consumeToken("reset", token);
      const u = await userById(t.userId);
      if (!u || u.user.status === "disabled") throw new BuilderError("invalid_token", "This link is invalid or has expired.");
      const pw = passwordOrThrow(password, [u.user.email.split("@")[0]!, u.user.name]);
      const user = await saveUser({ ...u.user, passwordHash: await hashPassword(pw, { iterations }), sessionEpoch: u.user.sessionEpoch + 1 }, u.version);
      return publicUser(user);
    },

    async invite(input: { email: string; name: string; role: string; locale?: string }, inviter: PublicUser, link: (token: string) => string, vars: { site: string }): Promise<PublicUser> {
      const email = parseOrThrow(EmailSchema, input.email, "Enter a valid email address.");
      const name = parseOrThrow(NameSchema, input.name, "Enter a name.");
      if (!isRole(input.role)) throw new BuilderError("validation_failed", "Pick a role.", [{ path: "role", message: `One of ${ROLES.join(", ")}.` }]);
      if (!assignableRoles(inviter.role).includes(input.role)) throw new BuilderError("forbidden", "You cannot give this role.");
      let user: User;
      const existing = await userByEmail(email);
      if (existing) {
        if (existing.user.status !== "invited") throw new BuilderError("email_taken", "A user with this email already exists.", [{ path: "email", message: "Already used." }]);
        user = await saveUser({ ...existing.user, name, role: input.role }, existing.version);
      } else user = await createUser({ email, name, role: input.role, status: "invited", invitedBy: inviter.id, ...(input.locale ? { locale: input.locale } : {}) });
      const token = await issueToken("invite", user.id, inviteTtl);
      await sendMail(user, "invite", { site: vars.site, inviter: inviter.name, link: link(token), days: Math.round(inviteTtl / 86_400_000) });
      return publicUser(user);
    },

    async acceptInvite(token: string, input: { name?: string; password: string }, meta: { ip?: string; userAgent?: string } = {}): Promise<{ user: PublicUser; token: string }> {
      const t = await consumeToken("invite", token);
      const u = await userById(t.userId);
      if (!u || u.user.status !== "invited") throw new BuilderError("invalid_token", "This invitation is no longer valid.");
      const name = input.name ? parseOrThrow(NameSchema, input.name, "Enter your name.") : u.user.name;
      const pw = passwordOrThrow(input.password, [u.user.email.split("@")[0]!, name]);
      const user = await saveUser({ ...u.user, name, status: "active", passwordHash: await hashPassword(pw, { iterations }) }, u.version);
      return { user: publicUser(user), token: await newSession(user, meta) };
    },

    async getUser(id: string): Promise<PublicUser | null> {
      const u = await userById(id);
      return u ? publicUser(u.user) : null;
    },

    async listUsers(): Promise<PublicUser[]> {
      return (await listAll<User>(store, C.users)).map((r) => publicUser(r.value)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    /** Role/name/status changes with owner protection (the last active owner cannot be removed or demoted). */
    async updateUser(actor: PublicUser, id: string, patch: { name?: string; role?: string; status?: "active" | "disabled"; locale?: string }): Promise<PublicUser> {
      const u = await userById(id);
      if (!u) throw new BuilderError("not_found", "User not found.");
      const self = actor.id === id;
      if (!self && !assignableRoles(actor.role).includes(u.user.role)) throw new BuilderError("forbidden", "You cannot change this user.");
      const next: User = { ...u.user };
      if (patch.name !== undefined) next.name = parseOrThrow(NameSchema, patch.name, "Enter a name.");
      if (patch.locale !== undefined) next.locale = patch.locale;
      if (patch.role !== undefined && patch.role !== u.user.role) {
        if (!isRole(patch.role)) throw new BuilderError("validation_failed", "Pick a role.", [{ path: "role", message: `One of ${ROLES.join(", ")}.` }]);
        if (!assignableRoles(actor.role).includes(patch.role) || (self && actor.role !== "owner")) throw new BuilderError("forbidden", "You cannot give this role.");
        next.role = patch.role;
      }
      if (patch.status !== undefined && patch.status !== u.user.status) {
        if (self) throw new BuilderError("forbidden", "You cannot disable your own account.");
        if (u.user.status === "invited") throw new BuilderError("bad_request", "Pending invitations can only be deleted.");
        next.status = patch.status;
        if (patch.status === "disabled") next.sessionEpoch++;
      }
      if (u.user.role === "owner" && u.user.status === "active" && (next.role !== "owner" || next.status !== "active")) await assertAnotherOwner(id);
      return publicUser(await saveUser(next, u.version));
    },

    async removeUser(actor: PublicUser, id: string): Promise<void> {
      const u = await userById(id);
      if (!u) throw new BuilderError("not_found", "User not found.");
      if (actor.id === id) throw new BuilderError("forbidden", "You cannot delete your own account.");
      if (!assignableRoles(actor.role).includes(u.user.role)) throw new BuilderError("forbidden", "You cannot delete this user.");
      if (u.user.role === "owner") await assertAnotherOwner(id);
      await store.delete(C.users, id);
      await store.delete(C.userEmails, u.user.email).catch(() => false);
    },
  };

  async function assertAnotherOwner(exceptId: string): Promise<void> {
    const owners = (await listAll<User>(store, C.users)).filter((r) => r.value.role === "owner" && r.value.status === "active" && r.value.id !== exceptId);
    if (owners.length === 0) throw new BuilderError("bad_request", "The site needs at least one active owner.");
  }

  return auth;
}
