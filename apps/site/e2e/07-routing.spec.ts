import { expect, test } from "@playwright/test";
import { api, login } from "./helpers";

test("unknown addresses get the 404 page", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /home|back/i }).first()).toBeVisible();
  // The site header and footer still frame the page.
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

test("a redirect added in the admin sends visitors on", async ({ page }) => {
  await login(page);
  await page.goto("/admin/redirects");
  await page.getByRole("button", { name: "Add redirect" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "From" }).fill("/old-about");
  await dialog.getByRole("textbox", { name: "To" }).fill("/about");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: "/old-about" })).toBeVisible();

  await page.context().clearCookies();
  const res = await page.request.get("/old-about", { maxRedirects: 0 });
  expect([301, 308]).toContain(res.status());
  expect(res.headers()["location"]).toMatch(/\/about$/);
  await page.goto("/old-about");
  await expect(page).toHaveURL(/\/about$/);
});

test("maintenance mode answers 503 with Retry-After; admin, editors and previews pass", async ({ page, browser }) => {
  await login(page);
  const on = await api(page.request, "PATCH", "/site", { maintenance: { enabled: true, message: { en: "Back after the stocktake", tr: "Sayımdan sonra dönüyoruz" } } });
  expect(on.status, JSON.stringify(on.body)).toBe(200);
  const visitor = await browser.newContext();
  try {
    for (const path of ["/", "/about", "/shop", "/tr"]) {
      const res = await visitor.request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(503);
      expect(Number(res.headers()["retry-after"]), path).toBeGreaterThan(0);
      expect(res.headers()["cache-control"], path).toContain("no-store");
    }
    const vp = await visitor.newPage();
    const res = await vp.goto("/about");
    expect(res?.status()).toBe(503);
    await expect(vp.getByText("Back after the stocktake")).toBeVisible();
    expect((await vp.goto("/tr/hakkimizda"))?.status()).toBe(503);
    await expect(vp.getByText("Sayımdan sonra dönüyoruz")).toBeVisible();

    // Never blocked: the admin (UI + API) and robots.txt.
    expect((await visitor.request.get("/admin", { maxRedirects: 0 })).status()).toBe(200);
    expect((await visitor.request.get("/admin/api/session")).status()).toBe(200);
    expect((await visitor.request.get("/robots.txt")).status()).toBe(200);

    // A draft preview link passes.
    const pages = (await api(page.request, "GET", "/pages")).body as { id: string; slugs: Record<string, string> }[];
    const id = pages.find((p) => p.slugs.en === "about")?.id;
    expect(id).toBeTruthy();
    const tok = await api(page.request, "POST", `/pages/${id}/preview`, {});
    const preview = await visitor.request.get(`/about?preview=${encodeURIComponent((tok.body as { token: string }).token)}`);
    expect(preview.status()).toBe(200);

    // Signed-in admin users see the live site.
    const signedIn = await page.request.get("/about");
    expect(signedIn.status()).toBe(200);
    expect(await signedIn.text()).not.toContain("Back after the stocktake");
  } finally {
    const off = await api(page.request, "PATCH", "/site", { maintenance: { enabled: false } });
    expect(off.status).toBe(200);
    await visitor.close();
  }
  expect((await page.context().request.get("/about")).status()).toBe(200);
});
