import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Components render through react-native-web in jsdom: same props, real DOM roles to assert on.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "react-native": "react-native-web" } },
  test: {
    projects: [
      { extends: true, test: { name: "core", environment: "node", include: ["src/**/*.test.ts"] } },
      { extends: true, test: { name: "ui", environment: "jsdom", include: ["src/**/*.test.tsx"], setupFiles: ["./test/setup.ts"] } },
    ],
  },
});
