#!/usr/bin/env node
// Build a library package (builder, commerce-admin, native) into <package>/.npm.
//   node scripts/release/build-library.mjs packages/builder
// The workspace packages it depends on must be built first (the release order takes care of it):
// their types are read from .npm/dist, like an npm user gets them.
import fs from "node:fs";
import path from "node:path";
import { compile, distExports, walk } from "./compile.mjs";
import { ROOT } from "./lib.mjs";

const dir = process.argv[2];
if (!dir) throw new Error("usage: build-library.mjs <package folder>");
const PKG = path.join(ROOT, dir);
const readPkg = (d) => JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8"));
const pkg = readPkg(PKG);

const siblings = fs.readdirSync(path.join(ROOT, "packages")).map((d) => path.join(ROOT, "packages", d)).filter((d) => fs.existsSync(path.join(d, "package.json")));
const paths = {};
const dependencies = {};
for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
  if (!String(range).startsWith("workspace:")) {
    dependencies[name] = range;
    continue;
  }
  const dep = siblings.find((d) => readPkg(d).name === name);
  const built = path.join(dep, ".npm");
  if (!fs.existsSync(path.join(built, "package.json"))) throw new Error(`build ${name} before ${pkg.name}`);
  dependencies[name] = `^${readPkg(dep).version}`;
  for (const [key, target] of Object.entries(readPkg(built).exports)) {
    if (typeof target !== "object") continue;
    paths[name + key.slice(1)] = [path.relative(PKG, path.join(built, target.types)).replace(/^(?!\.)/, "./")];
  }
}

const license = fs.existsSync(path.join(PKG, "LICENSE.md")) ? "LICENSE.md" : "LICENSE";
const { OUT, DIST } = compile({ pkgDir: PKG, exclude: ["src/test-fixtures.ts"], types: ["node"], paths });

const { scripts: _s, devDependencies: _d, files: _f, ...rest } = pkg;
const out = { ...rest, exports: distExports(pkg.exports), files: ["dist", "README.md", "CHANGELOG.md", license], ...(Object.keys(dependencies).length ? { dependencies } : {}) };
fs.writeFileSync(path.join(OUT, "package.json"), JSON.stringify(out, null, 2) + "\n");
for (const f of ["README.md", "CHANGELOG.md", license]) fs.copyFileSync(path.join(PKG, f), path.join(OUT, f));
console.log(`✓ ${pkg.name}@${pkg.version} → ${path.relative(process.cwd(), OUT)} (${walk(DIST).length} files)`);
