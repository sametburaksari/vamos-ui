import { expect, test } from "@playwright/test";
import { axe, shot } from "./helpers";

const PUBLIC = ["/", "/about", "/spring-notes", "/shop", "/shop/canvas-tote", "/cart", "/checkout", "/order", "/returns", "/tr", "/no-such-page"];

for (const path of PUBLIC) {
  test(`axe: ${path} has no WCAG A/AA violations`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const violations = await axe(page);
    expect(violations, violations.join("\n")).toEqual([]);
  });
}

for (const path of ["/", "/shop/canvas-tote", "/checkout", "/no-such-page"]) {
  test(`axe (dark): ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(path);
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.waitForLoadState("networkidle");
    const violations = await axe(page);
    expect(violations, violations.join("\n")).toEqual([]);
  });
}

test("public pages at 360 px (light + dark)", async ({ page }) => {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 780 });
    for (const path of ["/", "/about", "/shop", "/shop/canvas-tote", "/cart", "/checkout", "/order", "/no-such-page"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      // No sideways scrolling on a phone.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect.soft(overflow, `${path} overflows by ${overflow}px at 360`).toBeLessThanOrEqual(0);
      await shot(page, `public${path === "/" ? "-home" : path.replace(/\//g, "-")}-360-${scheme}`, { fullPage: true });
    }
  }
});
