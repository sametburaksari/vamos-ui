import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Core tests run in node; React UI tests (*.test.tsx) run in jsdom with the setup file.
export default defineConfig({
  plugins: [react()],
  test: {
    projects: [
      { extends: true, test: { name: "core", environment: "node", include: ["src/**/*.test.ts"], testTimeout: 15_000 } },
      { extends: true, test: { name: "ui", environment: "jsdom", include: ["src/**/*.test.tsx"], setupFiles: ["./test/setup.ts"], testTimeout: 15_000, css: false } },
    ],
  },
});
