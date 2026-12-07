import { expect, test } from "@playwright/test";
import { login } from "./helpers";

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
