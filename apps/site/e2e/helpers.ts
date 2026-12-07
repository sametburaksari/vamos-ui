import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export const OWNER = { name: "Test Owner", email: "owner@example.test", password: "correct-horse-battery" };
export const EDITOR = { name: "Test Editor", email: "editor@example.test", password: "maple-river-quiet-42" };
export const BUYER = { name: "Deniz", surname: "Tester", email: "buyer@example.test", phone: "05550000000", address: "Test Street 12, Flat 3", district: "Center", city: "Testville" };

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCREENS = path.join(here, "screens");
mkdirSync(SCREENS, { recursive: true });

export const dataDir = () => process.env.E2E_DATA_DIR!;

/** Mails the dev mailer wrote to $DATA_DIR/outbox.jsonl. */
export function outbox(): { to: string; subject: string; text: string }[] {
  try {
    return readFileSync(path.join(dataDir(), "outbox.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

/** Admin API call with the CSRF header and the site origin (like the admin client). */
export async function api(req: APIRequestContext, method: string, p: string, data?: unknown) {
  const res = await req.fetch(`/admin/api${p}`, { method, headers: { "x-vamos-csrf": "1", origin: new URL(process.env.E2E_BASE ?? "http://localhost:3300").origin, ...(data !== undefined ? { "content-type": "application/json" } : {}) }, ...(data !== undefined ? { data: JSON.stringify(data) } : {}) });
  const body = res.status() === 204 ? null : await res.json().catch(() => null);
  return { status: res.status(), body };
}

/** Signs in through the API (the cookie lands in the page's context). */
export async function login(page: Page, who: { email: string; password: string } = OWNER) {
  const r = await api(page.request, "POST", "/login", { email: who.email, password: who.password });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

export async function shot(page: Page, name: string, opts: { fullPage?: boolean } = {}) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SCREENS, `${name}.png`), fullPage: opts.fullPage ?? false, animations: "disabled" });
}

/** Screenshots at 900 and 1440 px wide, light and dark (admin: system mode follows colorScheme). */
export async function shotMatrix(page: Page, name: string, go: () => Promise<void>) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [900, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await go();
      await shot(page, `${name}-${width}-${scheme}`);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
}

export async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(r.passes.length, "axe ran rules on the page").toBeGreaterThan(10);
  return r.violations.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}
