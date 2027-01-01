import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { BuilderError } from "../errors";
import { createAuth, type MailMessage } from "./auth";
import { DEFAULT_PBKDF2_ITERATIONS, checkPassword, hashPassword, needsRehash, parsePasswordHash, verifyPassword } from "./password";
import { can, DEFAULT_PERMISSIONS, extendPermissions } from "./roles";
import { checkCsrf, parseCookies, serializeCookie } from "./http";

const errCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuilderError) return e.code;
    throw e;
  }
  return "ok";
};

const setupAuth = (extra: Partial<Parameters<typeof createAuth>[0]> = {}) => {
  let t = Date.parse("2026-12-07T10:00:00Z");
  const mail: MailMessage[] = [];
  const auth = createAuth({ store: memoryStore(), iterations: 1000, now: () => new Date(t), mailer: { send: async (m) => void mail.push(m) }, ...extra });
  return { auth, mail, tick: (ms: number) => void (t += ms) };
};
const OWNER = { email: "Owner@Example.com", name: "Deniz Kaya", password: "correct horse battery" };
const tokenFrom = (text: string) => /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "";

describe("password hashing", () => {
  it("uses ≥310k iterations by default with a versioned string", async () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(310_000);
    const h = await hashPassword("a long secret", { iterations: 1000 });
    expect(h).toMatch(/^\$pbkdf2-sha256\$v=1\$i=1000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    expect(await verifyPassword("a long secret", h)).toBe(true);
    expect(await verifyPassword("a long secreT", h)).toBe(false);
    expect(await verifyPassword("x", "$md5$abc")).toBe(false);
    expect(needsRehash(h)).toBe(true);
    expect(parsePasswordHash(h)?.iterations).toBe(1000);
    expect(await hashPassword("a long secret", { iterations: 1000 })).not.toBe(h); // per-user salt
  });

  it("matches a PBKDF2-HMAC-SHA256 reference vector", async () => {
    // RFC 7914 §11: PBKDF2-HMAC-SHA256(P="passwd", S="salt", c=1, dkLen=64), first 32 bytes.
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("passwd"), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode("salt"), iterations: 1 }, key, 256));
    expect(Buffer.from(bits).toString("hex")).toBe("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc");
  });

  it("rejects weak passwords", () => {
    expect(checkPassword("short")).toMatch(/10/);
    expect(checkPassword("aaaaaaaaaaaa")).toMatch(/repeat/);
    expect(checpw("deniz-kaya-2026", ["deniz"])).toMatch(/name/);
    expect(checkPassword("correct horse battery")).toBeNull();
  });
});
const checpw = (p: string, c: string[]) => checkPassword(p, {}, c);

describe("roles", () => {
  it("maps roles to permissions and accepts extension grants", () => {
    expect(can("owner", "anything.at.all")).toBe(true);
    expect(can("editor", "pages.publish")).toBe(true);
    expect(can("editor", "users.write")).toBe(false);
    expect(can("viewer", "pages.write")).toBe(false);
    const map = extendPermissions(DEFAULT_PERMISSIONS, [{ shop_manager: ["commerce.orders.read"] }]);
    expect(can("shop_manager", "commerce.orders.read", map)).toBe(true);
    expect(can("editor", "commerce.orders.read", map)).toBe(false);
  });
});

describe("cookies and CSRF", () => {
  it("serializes and parses cookies", () => {
    expect(serializeCookie("__Host-s", "a b", { secure: true, maxAge: 60 })).toBe("__Host-s=a%20b; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax");
    expect(parseCookies("a=1; b=x%20y; a=2")).toEqual({ a: "1", b: "x y" });
  });

  it("requires same origin and the custom header on writes", () => {
    const url = "https://shop.example/admin/api/pages";
    const ok = new Request(url, { method: "POST", headers: { origin: "https://shop.example", "sec-fetch-site": "same-origin", "x-vamos-csrf": "1" } });
    expect(checkCsrf(ok).ok).toBe(true);
    expect(checkCsrf(new Request(url, { method: "POST", headers: { origin: "https://evil.example", "x-vamos-csrf": "1" } })).ok).toBe(false);
    expect(checkCsrf(new Request(url, { method: "POST", headers: { "sec-fetch-site": "cross-site", "x-vamos-csrf": "1" } })).ok).toBe(false);
    expect(checkCsrf(new Request(url, { method: "POST", headers: { origin: "https://shop.example" } })).ok).toBe(false);
    expect(checkCsrf(new Request(url, { method: "POST", headers: { origin: "https://preview.example", "x-vamos-csrf": "1" } }), ["https://preview.example"]).ok).toBe(true);
    expect(checkCsrf(new Request(url)).ok).toBe(true);
  });
});

describe("auth service", () => {
  it("runs first-run setup exactly once and normalizes the email", async () => {
    const { auth } = setupAuth();
    expect(await auth.setupRequired()).toBe(true);
    const r = await auth.setup(OWNER);
    expect(r.user).toMatchObject({ email: "owner@example.com", role: "owner", status: "active" });
    expect("passwordHash" in r.user).toBe(false);
    expect(await auth.setupRequired()).toBe(false);
    expect(await errCode(auth.setup({ ...OWNER, email: "second@example.com" }))).toBe("setup_done");
  });

  it("concurrent setups create one owner", async () => {
    const { auth } = setupAuth();
    const results = await Promise.allSettled([auth.setup(OWNER), auth.setup({ ...OWNER, email: "other@example.com" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await auth.listUsers()).toHaveLength(1);
  });

  it("requires the setup token when configured", async () => {
    const { auth } = setupAuth({ setupToken: "deploy-secret-123" });
    expect(await errCode(auth.setup(OWNER))).toBe("forbidden");
    expect(await errCode(auth.setup({ ...OWNER, setupToken: "deploy-secret-123" }))).toBe("ok");
  });

  it("logs in, stores only token hashes, rolls and revokes sessions", async () => {
    const { auth, tick } = setupAuth({ sessionTtlMs: 10_000, sessionRefreshMs: 1000 });
    await auth.setup(OWNER);
    const { token, user } = await auth.login({ email: "OWNER@example.com", password: OWNER.password });
    expect((await auth.session(token))?.user.id).toBe(user.id);
    tick(5000);
    const s = await auth.session(token);
    expect(s?.refreshed).toBe(true);
    tick(8000); // 13 s after login, 8 s after the refresh
    expect(await auth.session(token)).not.toBeNull();
    tick(11_000);
    expect(await auth.session(token)).toBeNull();
    const again = await auth.login({ email: OWNER.email, password: OWNER.password });
    const other = await auth.login({ email: OWNER.email, password: OWNER.password });
    await auth.logout(again.token);
    expect(await auth.session(again.token)).toBeNull();
    expect(await auth.session(other.token)).not.toBeNull();
    await auth.logoutAll(user.id);
    expect(await auth.session(other.token)).toBeNull();
  });

  it("throttles failed logins per IP + email", async () => {
    const { auth, tick } = setupAuth({ throttle: { maxFailures: 3, windowMs: 60_000 } });
    await auth.setup(OWNER);
    for (let i = 0; i < 3; i++) expect(await errCode(auth.login({ email: OWNER.email, password: "wrong password!" }, { ip: "203.0.113.9" }))).toBe("unauthorized");
    let err: BuilderError | undefined;
    try {
      await auth.login({ email: OWNER.email, password: OWNER.password }, { ip: "203.0.113.9" });
    } catch (e) {
      err = e as BuilderError;
    }
    expect(err?.code).toBe("rate_limited");
    expect(Number(err?.headers?.["retry-after"])).toBeGreaterThan(0);
    // another IP is not locked
    expect(await errCode(auth.login({ email: OWNER.email, password: OWNER.password }, { ip: "198.51.100.1" }))).toBe("ok");
    tick(61_000);
    expect(await errCode(auth.login({ email: OWNER.email, password: OWNER.password }, { ip: "203.0.113.9" }))).toBe("ok");
    // unknown emails fail the same way
    expect(await errCode(auth.login({ email: "nobody@example.com", password: "whatever12345" }))).toBe("unauthorized");
  });

  it("resets passwords with single-use expiring tokens without leaking accounts", async () => {
    const { auth, mail, tick } = setupAuth();
    await auth.setup(OWNER);
    const session = await auth.login({ email: OWNER.email, password: OWNER.password });
    await auth.requestPasswordReset("nobody@example.com", (t) => `https://x/reset?token=${t}`, { site: "Corner Bakery" });
    expect(mail).toHaveLength(0);
    await auth.requestPasswordReset(OWNER.email, (t) => `https://x/reset?token=${t}`, { site: "Corner Bakery" });
    expect(mail[0]?.subject).toBe("Reset your password for Corner Bakery");
    const token = tokenFrom(mail[0]!.text);
    await auth.resetPassword(token, "a brand new passphrase");
    expect(await errCode(auth.resetPassword(token, "another new passphrase"))).toBe("invalid_token");
    expect(await auth.session(session.token)).toBeNull(); // reset signs out everywhere
    expect(await errCode(auth.login({ email: OWNER.email, password: "a brand new passphrase" }))).toBe("ok");
    await auth.requestPasswordReset(OWNER.email, (t) => `https://x/reset?token=${t}`, { site: "S" });
    tick(3600_001);
    expect(await errCode(auth.resetPassword(tokenFrom(mail[1]!.text), "yet another passphrase"))).toBe("invalid_token");
  });

  it("invites users with role limits and owner protection", async () => {
    const { auth, mail } = setupAuth();
    const { user: owner } = await auth.setup({ ...OWNER, locale: "tr" });
    const editor = await auth.invite({ email: "editor@example.com", name: "Ece", role: "editor", locale: "tr" }, owner, (t) => `/admin/invite?token=${t}`, { site: "Köşe Fırını" });
    expect(editor.status).toBe("invited");
    expect(mail[0]?.subject).toBe("Deniz Kaya sizi Köşe Fırını yönetimine davet etti");
    const accepted = await auth.acceptInvite(tokenFrom(mail[0]!.text), { password: "maple syrup pancakes" });
    expect(accepted.user.status).toBe("active");
    expect(await errCode(auth.invite({ email: "x@example.com", name: "X", role: "owner" }, accepted.user, () => "", { site: "S" }))).toBe("forbidden");
    expect(await errCode(auth.invite({ email: "editor@example.com", name: "E", role: "editor" }, owner, () => "", { site: "S" }))).toBe("email_taken");
    expect(await errCode(auth.updateUser(owner, owner.id, { role: "admin" }))).toBe("bad_request");
    expect(await errCode(auth.removeUser(owner, owner.id))).toBe("forbidden");
    expect(await errCode(auth.updateUser(accepted.user, owner.id, { name: "Hacked" }))).toBe("forbidden");
    const disabled = await auth.updateUser(owner, editor.id, { status: "disabled" });
    expect(disabled.status).toBe("disabled");
    expect(await auth.session(accepted.token)).toBeNull();
    await auth.removeUser(owner, editor.id);
    expect(await auth.listUsers()).toHaveLength(1);
  });
});
