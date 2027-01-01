// Compiles a workspace package (src/*.ts, imported directly inside the repo) into <package>/.npm:
// dist/ with JS + .d.ts that Node ESM and every bundler can load, and a package.json for npm.
// Used by packages/ui/scripts/build-npm.mjs and scripts/release/build-panel-package.mjs.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** "./src/x.ts" → { types, default } in dist; stylesheets and JSON keep a plain path. */
export function distExports(exportsField) {
  const out = {};
  for (const [key, target] of Object.entries(exportsField)) {
    if (/\.(css|json)$/.test(target)) {
      out[key] = target.replace("./src/", "./dist/");
      continue;
    }
    const js = target.replace("./src/", "./dist/").replace(/\.tsx?$/, ".js");
    out[key] = { types: js.replace(/\.js$/, ".d.ts"), default: js };
  }
  return out;
}

/**
 * @param {object} o
 * @param {string} o.pkgDir absolute package folder
 * @param {string[]} [o.exclude] extra tsc excludes, relative to the package
 * @param {string[]} [o.types] ambient type packages the source needs
 * @param {Record<string, string[]>} [o.paths] where to read the types of other workspace packages:
 *   their built .d.ts files. Without it tsc follows the workspace link into their src/*.ts.
 */
export function compile({ pkgDir, exclude = [], types = [], paths }) {
  const OUT = path.join(pkgDir, ".npm");
  const DIST = path.join(OUT, "dist");
  const SRC = path.join(pkgDir, "src");
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // 1. Compile (JS + declarations), tests excluded. "use client" directives are kept by tsc.
  const tsconfig = path.join(pkgDir, "tsconfig.npm.json");
  fs.writeFileSync(
    tsconfig,
    JSON.stringify({
      extends: "../../tsconfig.base.json",
      compilerOptions: { noEmit: false, declaration: true, declarationMap: false, sourceMap: false, jsx: "react-jsx", outDir: ".npm/dist", rootDir: "src", types, ...(paths ? { paths } : {}) },
      include: ["src"],
      exclude: ["src/**/*.test.ts", "src/**/*.test.tsx", ...exclude],
    }),
  );
  try {
    execFileSync(path.join(pkgDir, "node_modules/.bin/tsc"), ["-p", tsconfig], { cwd: pkgDir, stdio: "inherit" });
  } finally {
    fs.rmSync(tsconfig, { force: true });
  }

  // 2. Make relative specifiers fully specified (./button → ./button.js, ./charts → ./charts/index.js)
  //    so the package works in Node ESM and in every bundler.
  const SPEC = /((?:from|import)\s*\(?\s*["'])(\.{1,2}(?:\/[^"']*)?)(["'])/g;
  const resolveSpec = (file, spec) => {
    if (/\.(js|json|css)$/.test(spec)) return spec;
    const base = path.resolve(path.dirname(file), spec);
    if (!/(^|\/)\.{1,2}\/?$/.test(spec) && fs.existsSync(base + ".js")) return spec + ".js";
    if (fs.existsSync(path.join(base, "index.js"))) return spec.replace(/\/$/, "") + "/index.js";
    return spec;
  };
  let unresolved = 0;
  for (const file of walk(DIST)) {
    if (!/\.(js|d\.ts)$/.test(file)) continue;
    const code = fs.readFileSync(file, "utf8");
    const next = code.replace(SPEC, (_m, a, spec, z) => {
      const r = resolveSpec(file, spec);
      if (r === spec && !/\.(js|json|css)$/.test(spec)) unresolved++;
      return a + r + z;
    });
    if (next !== code) fs.writeFileSync(file, next);
  }
  if (unresolved) console.warn(`! ${unresolved} relative imports could not be resolved`);

  // 3. Non-TS assets: stylesheets and JSON data (JSON imports get the import attribute Node needs).
  for (const file of walk(SRC)) {
    if (!/\.(css|json)$/.test(file)) continue;
    const to = path.join(DIST, path.relative(SRC, file));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(file, to);
  }
  for (const file of walk(DIST)) {
    if (!file.endsWith(".js")) continue;
    const code = fs.readFileSync(file, "utf8");
    const next = code
      .replace(/(import\s+[\w{}\s,*]+\s+from\s+["'][^"']+\.json["'])(?!\s*with)/g, '$1 with { type: "json" }')
      // dynamic imports of JSON (lazy data files) need the attribute in Node ESM too
      .replace(/(import\(\s*["'][^"']+\.json["'])\s*\)/g, '$1, { with: { type: "json" } })');
    if (next !== code) fs.writeFileSync(file, next);
  }
  return { OUT, DIST };
}
