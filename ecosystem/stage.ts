/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Collects everything the desktop app ships in release/stage. Usage: node ecosystem/stage.ts [--installer]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";

import { productInfo } from "./lib/product.ts";

const REPO = join(import.meta.dirname, ".."), STAGE = join(REPO, "release/stage");
const esbuild = createRequire(join(REPO, "package.json"))("esbuild");
const product = productInfo(), { version, vencordRevision } = product;

function build(target: string, ...flags: string[]) {
    execFileSync(process.execPath, ["--require=./scripts/suppressExperimentalWarnings.js", "scripts/build/build.mjs", ...flags],
        { cwd: REPO, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, VENCORD_REMOTE: "Vencord/Vencord", VENCORD_HASH: vencordRevision.slice(0, 9) } });
    mkdirSync(join(STAGE, target), { recursive: true });
    for (const f of readdirSync(join(REPO, "dist")).filter(f => /^(patcher|preload|renderer)\.(js|css)(\.LEGAL\.txt)?$/.test(f))) cpSync(join(REPO, "dist", f), join(STAGE, target, f));
}

rmSync(STAGE, { recursive: true, force: true });
// The app updates Vencord from the official source. Vencord's own updater would replace this build with one that lacks the person's plugins.
build("build", "--standalone", "--disable-updater");
// Last, because it leaves dist/ in the state the campaign expects.
build("testbuild", "--dev");

await esbuild.build({ entryPoints: { campaign: "ecosystem/campaign.ts" }, absWorkingDir: REPO, bundle: true, platform: "node", format: "esm", target: "node22", outdir: STAGE, outExtension: { ".js": ".mjs" } });
await esbuild.build({ entryPoints: { main: "ecosystem/desktop/main.ts" }, absWorkingDir: REPO, bundle: true, platform: "node", format: "esm", target: "node22", external: ["electron"], outdir: "ecosystem/desktop/app", outExtension: { ".js": ".mjs" } });

// The source, for building Vencord again with a person's own plugins. Packages are copied without pnpm's links.
const source = join(STAGE, "source"), copied = new Map<string, string>();
for (const f of ["src", "scripts", "package.json", "tsconfig.json", "ecosystem/product.json", "ecosystem/builder"]) cpSync(join(REPO, f), join(source, f), { recursive: true, filter: p => !/[\\/]userplugins$/.test(p) });
function copyPackage(name: string, from: string) {
    const dir = realpathSync(findPackage(name, from)), { version: found, dependencies = {}, optionalDependencies = {} } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (copied.has(name)) {
        if (copied.get(name) !== found) throw new Error(`Two versions of ${name} are needed: ${copied.get(name)} and ${found}`);
        return;
    }
    copied.set(name, found);
    cpSync(dir, join(source, "node_modules", name), { recursive: true, filter: p => !relative(dir, p).split(sep).includes("node_modules") && !/\.(map|d\.[cm]?ts|md)$/.test(p) });
    // These two only have types that Vencord uses, and a build does not read types
    for (const dependency of Object.keys(dependencies)) if (dependency !== "moment" && dependency !== "type-fest") copyPackage(dependency, dir);
    for (const dependency of Object.keys(optionalDependencies)) if (dependency === "@esbuild/win32-x64") copyPackage(dependency, dir);
}
function findPackage(name: string, from: string): string {
    for (let dir = from; ; dir = dirname(dir)) {
        const found = join(dir, "node_modules", name);
        if (existsSync(join(found, "package.json"))) return found;
        if (dirname(dir) === dir) throw new Error(`${name} is not installed`);
    }
}
for (const name of ["esbuild", "@vencord/discord-types", "@intrnl/xxhash64", "@vap/core", "@vap/shiki", "diff", "fflate", "gifenc", "p-limit", "ts-pattern"]) copyPackage(name, REPO);
// One file each, instead of the many packages they depend on
for (const [name, tool, entry] of [["html-minifier-terser", "minify", "html-minifier-terser"], ["svgo", "optimize", "svgo/browser"]]) {
    await esbuild.build({ stdin: { contents: `export { ${tool} } from "${entry}";`, resolveDir: REPO }, bundle: true, minify: true, platform: "node", format: "cjs", target: "node22", outfile: join(source, "node_modules", name, "index.js"), legalComments: "eof" });
    writeFileSync(join(source, "node_modules", name, "package.json"), JSON.stringify({ name, main: "index.js" }));
    cpSync(join(REPO, "node_modules", name, "LICENSE"), join(source, "node_modules", name, "LICENSE"));
}
// The build only reads the version of this one
mkdirSync(join(source, "node_modules/@vencord/monaco-editor"), { recursive: true });
cpSync(join(REPO, "node_modules/@vencord/monaco-editor/package.json"), join(source, "node_modules/@vencord/monaco-editor/package.json"));

for (const f of ["index.html", "app.js", "style.css", "assets"]) cpSync(join(REPO, "ecosystem/manager", f), join(STAGE, "manager", f), { recursive: true });
cpSync(join(REPO, "docs/brand/n3kcord.svg"), join(STAGE, "manager/logo.svg"));
for (const f of ["n3kcord-phoenix.exe", "n3kcord_hook.dll"]) cpSync(join(REPO, "phoenix/target/release", f), join(STAGE, "phoenix", f));
cpSync(join(REPO, "phoenix/engine/types.ts"), join(source, "phoenix/engine/types.ts"));
cpSync(join(REPO, "ecosystem/sandbox/injector.js"), join(STAGE, "sandbox/injector.js"));
cpSync(join(REPO, "ecosystem/lib/window.ps1"), join(STAGE, "window.ps1"));
cpSync(join(REPO, "testing/catalog.json"), join(STAGE, "catalog.json"));
cpSync(join(REPO, "testing/reports/plugins"), join(STAGE, "reports"), { recursive: true, filter: f => !f.includes("screenshots") });
cpSync(join(REPO, "LICENSE"), join(STAGE, "LICENSE"));
cpSync(join(REPO, "docs/UPSTREAM_CREDITS.md"), join(STAGE, "UPSTREAM_CREDITS.md"));
writeFileSync(join(STAGE, "product.json"), JSON.stringify(product, null, 4));

console.log(`Staged Vencord ${version} on official Vencord ${vencordRevision.slice(0, 9)}`);

if (process.argv.includes("--installer")) {
    execFileSync("pnpm", ["exec", "electron-builder", "--win", "--publish", "never", `-c.extraMetadata.version=${version}`], { cwd: join(REPO, "ecosystem/desktop"), stdio: ["ignore", "ignore", "inherit"], shell: true });
    console.log(`Installer: release/out/N3kCordManager-Setup-${version}.exe`);
}
