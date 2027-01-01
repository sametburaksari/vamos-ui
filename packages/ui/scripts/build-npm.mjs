#!/usr/bin/env node
// Build the publishable @vamos-ui/react package into packages/ui/.npm/
//   node packages/ui/scripts/build-npm.mjs        → then: cd packages/ui/.npm && npm publish
// The workspace keeps importing src/*.ts directly; only the npm package gets compiled JS + .d.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile, distExports, walk } from "../../../scripts/release/compile.mjs";

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(PKG, ".npm");
const DIST = path.join(OUT, "dist");

compile({ pkgDir: PKG, exclude: ["src/**/_fixtures*", "src/**/__tests__/**"] });

// package.json for npm: same exports, pointing at dist.
const pkg = JSON.parse(fs.readFileSync(path.join(PKG, "package.json"), "utf8"));
const out = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  license: pkg.license,
  type: "module",
  sideEffects: ["**/*.css"],
  exports: distExports(pkg.exports),
  files: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
  repository: { type: "git", url: "git+https://github.com/sametburaksari/vamos-ui.git", directory: "packages/ui" },
  homepage: "https://ui.vamos.ist",
  bugs: "https://github.com/sametburaksari/vamos-ui/issues",
  keywords: ["react", "components", "ui", "admin", "dashboard", "tailwindcss", "design-system", "vamos-ui"],
  peerDependencies: pkg.peerDependencies,
  peerDependenciesMeta: pkg.peerDependenciesMeta,
  dependencies: pkg.dependencies,
  publishConfig: { access: "public" },
};
fs.writeFileSync(path.join(OUT, "package.json"), JSON.stringify(out, null, 2) + "\n");
fs.copyFileSync(path.join(PKG, "LICENSE"), path.join(OUT, "LICENSE"));
fs.copyFileSync(path.join(PKG, "CHANGELOG.md"), path.join(OUT, "CHANGELOG.md"));
fs.writeFileSync(
  path.join(OUT, "README.md"),
  `# @vamos-ui/react

One component kit for every admin panel — CMS, CRM, HR, partner portals — and the websites around them.
Seven theme axes: mode, material (glass/solid), accent, density, font, corners (data-radius) and scene (data-scene).

Docs: https://ui.vamos.ist · Source: https://github.com/sametburaksari/vamos-ui

\`\`\`bash
pnpm add @vamos-ui/react
\`\`\`

\`\`\`css
/* app/globals.css (Tailwind CSS v4) */
@import "tailwindcss";
@import "@vamos-ui/react/styles.css";
\`\`\`

\`\`\`tsx
import { Button } from "@vamos-ui/react";

export default function Page() {
  return <Button>Save</Button>;
}
\`\`\`

Next.js with webpack (\`next build --webpack\`, the Next.js 15 default): add
\`experimental: { optimizePackageImports: ["@vamos-ui/react"] }\` to next.config, or a Server Component
that imports from the package root ships every client component. Turbopack and Vite need nothing.

Prefer to own the source? Copy single components with the CLI: \`npx vamos-ui add button\`.

MIT licensed. “Vamos UI” and the logo are trademarks of Vamos.
`,
);
const count = walk(DIST).length;
console.log(`✓ ${pkg.name}@${pkg.version} → ${path.relative(process.cwd(), OUT)} (${count} files)`);
