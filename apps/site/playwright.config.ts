import { defineConfig } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// One fresh DATA_DIR per run, created once in the runner process (workers inherit the env) and
// seeded with the demo content (no users: the first spec runs the setup screen).
if (!process.env.E2E_DATA_DIR) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "vamos-site-e2e-"));
  process.env.E2E_DATA_DIR = dir;
  const seed = spawnSync(process.execPath, [path.join(here, "node_modules/jiti/lib/jiti-cli.mjs"), "scripts/seed.ts"], { cwd: here, env: { ...process.env, DATA_DIR: dir, JITI_JSX: "1" }, encoding: "utf8" });
  if (seed.status !== 0) throw new Error(`seed failed:\n${seed.stdout}\n${seed.stderr}`);
}
const PORT = Number(process.env.E2E_PORT ?? 3300);

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // The specs build on each other (setup → pages → store → roles); one worker, in file order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: path.join(os.tmpdir(), "vamos-site-playwright"),
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: "chromium",
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    actionTimeout: 20_000,
    navigationTimeout: 90_000,
    reducedMotion: "reduce",
  },
  webServer: {
    command: `node_modules/.bin/next dev --turbopack -p ${PORT}`,
    url: `http://localhost:${PORT}/robots.txt`,
    reuseExistingServer: process.env.E2E_REUSE === "1",
    timeout: 240_000,
    env: { DATA_DIR: process.env.E2E_DATA_DIR!, VAMOS_FAKE_PAYMENTS: "1", PREVIEW_SECRET: "e2e-preview-secret-0123456789abcdef", ORDER_SECRET: "e2e-order-secret-0123456789abcdefghij", NODE_OPTIONS: "--max-old-space-size=3072" },
    stdout: "ignore",
    stderr: "pipe",
  },
});
