import { expect, test } from "@playwright/test";
import { login, shotMatrix } from "./helpers";

const SCREENS: [name: string, path: string, heading: RegExp][] = [
  ["admin-dashboard", "/admin", /Welcome back/],
  ["admin-store", "/admin/commerce", /^Store$/],
  ["admin-stock", "/admin/commerce/inventory", /^Stock$/],
  ["admin-users", "/admin/users", /^Users$/],
  ["admin-redirects", "/admin/redirects", /^Redirects$/],
];

test("key admin screens at 900/1440, light and dark", async ({ page }) => {
  await login(page);
  for (const [name, path, heading] of SCREENS) {
    await shotMatrix(page, name, async () => {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    });
  }
});
