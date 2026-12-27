/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Collects everything the desktop app ships in release/stage. Usage: node ecosystem/stage.ts [--installer]
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";

import { zipSync } from "fflate";

import { buildOverlay } from "../phoenix/overlay/build.ts";
import { EDITIONS, versionFor } from "./lib/editions.ts";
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
build("testbuild", "--dev");

await esbuild.build({ entryPoints: { campaign: "ecosystem/campaign.ts" }, absWorkingDir: REPO, bundle: true, platform: "node", format: "esm", target: "node22", outdir: STAGE, outExtension: { ".js": ".mjs" } });
await esbuild.build({ entryPoints: { main: "ecosystem/desktop/main.ts" }, absWorkingDir: REPO, bundle: true, platform: "node", format: "esm", target: "node22", external: ["electron"], outdir: "ecosystem/desktop/app", outExtension: { ".js": ".mjs" } });
await buildOverlay(esbuild, join(REPO, "phoenix/overlay"), join(REPO, "ecosystem/desktop/app/overlay"));

// The licences of everything the app ships besides Vencord, Electron (which brings its own file) and this fork
const licenses = new Map<string, string>();
const MIT = (owner: string) => `MIT License\n\nCopyright (c) ${owner}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n`;
const ISC = (owner: string) => `ISC License\n\nCopyright (c) ${owner}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.\n`;
function addLicense(dir: string) {
    const { name, version: found, license, author } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const files = readdirSync(dir).filter(f => /^(licen[sc]e|notice|copying)/i.test(f));
    const owner = typeof author === "string" ? author : author?.name;
    const standard = ({ MIT, ISC } as Record<string, (owner: string) => string>)[license];
    if (!files.length && !standard) throw new Error(`${name} has no licence file, and its licence is ${license}`);
    licenses.set(`${name} ${found} (${license})`, files.map(f => readFileSync(join(dir, f), "utf8")).join("\n") || standard(owner ?? `the authors of ${name}`));
}
licenses.set("windows-sys, windows-link and the Rust standard library, in phoenix/ (MIT or Apache-2.0)", MIT("Microsoft Corporation, and The Rust Project Developers"));

licenses.set("Monaco Editor, inside @vencord/monaco-editor (MIT). What it contains itself, such as DOMPurify and the Codicons font: https://github.com/microsoft/monaco-editor/blob/main/ThirdPartyNotices.txt", MIT("Microsoft Corporation"));
licenses.set("The Apache License 2.0, for the parts that name it", readFileSync(join(REPO, "node_modules/typescript/LICENSE.txt"), "utf8"));

// The source, for building Vencord again with a person's own plugins. Packages are copied without pnpm's links.
const source = join(STAGE, "source"), copied = new Map<string, string>();
for (const f of ["src", "scripts", "browser", "package.json", "tsconfig.json", "ecosystem/product.json", "ecosystem/builder"]) cpSync(join(REPO, f), join(source, f), { recursive: true, filter: p => !/[\\/]userplugins$/.test(p) });
function copyPackage(name: string, from: string) {
    const dir = realpathSync(findPackage(name, from)), { version: found, dependencies = {}, optionalDependencies = {} } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (copied.has(name)) {
        if (copied.get(name) !== found) throw new Error(`Two versions of ${name} are needed: ${copied.get(name)} and ${found}`);
        return;
    }
    copied.set(name, found);
    if (name !== "@vencord/discord-types") addLicense(dir);
    cpSync(dir, join(source, "node_modules", name), { recursive: true, filter: p => !relative(dir, p).split(sep).includes("node_modules") && (/^licen[sc]e/i.test(basename(p)) || !/\.(map|d\.[cm]?ts|md)$/.test(p)) });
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
for (const name of ["esbuild", "@vencord/discord-types", "@intrnl/xxhash64", "@vap/core", "@vap/shiki", "diff", "fflate", "gifenc", "p-limit", "ts-pattern", "@vencord/monaco-editor"]) copyPackage(name, REPO);
// One file each, instead of the many packages they depend on
for (const [name, tool, entry] of [["html-minifier-terser", "minify", "html-minifier-terser"], ["svgo", "optimize", "svgo/browser"]]) {
    const { metafile } = await esbuild.build({ metafile: true, stdin: { contents: `export { ${tool} } from "${entry}";`, resolveDir: REPO }, bundle: true, minify: true, platform: "node", format: "cjs", target: "node22", outfile: join(source, "node_modules", name, "index.js"), legalComments: "eof" });
    writeFileSync(join(source, "node_modules", name, "package.json"), JSON.stringify({ name, main: "index.js" }));
    for (const file of Object.keys(metafile!.inputs)) {
        const dir = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1];
        if (dir) addLicense(join(REPO, dir));
    }
}
// svgo/browser is one file that already contains these
const seen = new Set<string>();
(function addDependencies(name: string, from: string) {
    if (seen.has(name)) return;
    seen.add(name);
    const dir = realpathSync(findPackage(name, from));
    addLicense(dir);
    for (const dependency of Object.keys(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).dependencies ?? {})) addDependencies(dependency, dir);
})("svgo", REPO);
writeFileSync(join(STAGE, "THIRD_PARTY_LICENSES.txt"), [...licenses].sort().map(([title, text]) => `${"=".repeat(80)}\n${title}\n${"=".repeat(80)}\n\n${text.trim()}\n`).join("\n\n"));

cpSync(join(REPO, "phoenix/engine/types.ts"), join(source, "phoenix/engine/types.ts"));

// Built like on someone's computer, from the source above
const temporary = process.env.VENCORD_FORK_HOME = mkdtempSync(join(tmpdir(), "n3kcord-stage-"));
const { buildExtension, buildVencord } = await import("./lib/vencord-source.ts");
const included = { version, vencordVersion: product.vencordVersion, revision: vencordRevision, date: product.vencordDate };
for (const edition of EDITIONS) {
    const { files } = await buildVencord(included, edition);
    const target = join(STAGE, versionFor("build", edition));
    mkdirSync(target);
    for (const [name, content] of Object.entries(files)) writeFileSync(join(target, name), Buffer.from(content, "base64"));
}
// For computers that this app does not run on. Alone, Vencord has an official extension
const extension = `N3kCord-Browser-${version}.zip`;
mkdirSync(join(REPO, "release/out"), { recursive: true });
writeFileSync(join(REPO, "release/out", extension), zipSync(await buildExtension(included, "arabic")));
rmSync(temporary, { recursive: true, force: true });

for (const f of ["index.html", "app.js", "style.css", "assets"]) cpSync(join(REPO, "ecosystem/manager", f), join(STAGE, "manager", f), { recursive: true });
cpSync(join(REPO, "docs/brand/n3kcord.svg"), join(STAGE, "manager/logo.svg"));
cpSync(join(REPO, "docs/brand/n3kcord.png"), join(STAGE, "manager/logo.png"));
for (const f of ["n3kcord-phoenix.exe", "n3kcord_hook.dll"]) cpSync(join(REPO, "phoenix/target/release", f), join(STAGE, "phoenix", f));
cpSync(join(REPO, "ecosystem/sandbox/injector.js"), join(STAGE, "sandbox/injector.js"));
cpSync(join(REPO, "ecosystem/lib/window.ps1"), join(STAGE, "window.ps1"));
cpSync(join(REPO, "ecosystem/arabic.json"), join(STAGE, "arabic.json"));
cpSync(join(REPO, "testing/catalog.json"), join(STAGE, "catalog.json"));
cpSync(join(REPO, "testing/reports/plugins"), join(STAGE, "reports"), { recursive: true, filter: f => !f.includes("screenshots") });
cpSync(join(REPO, "LICENSE"), join(STAGE, "LICENSE"));
cpSync(join(REPO, "docs/UPSTREAM_CREDITS.md"), join(STAGE, "UPSTREAM_CREDITS.md"));
writeFileSync(join(STAGE, "product.json"), JSON.stringify(product, null, 4));

console.log(`Staged Vencord ${version} on official Vencord ${vencordRevision.slice(0, 9)}, and packed release/out/${extension}`);

if (process.argv.includes("--installer")) {
    execFileSync("pnpm", ["exec", "electron-builder", "--win", "--publish", "never", `-c.extraMetadata.version=${version}`], { cwd: join(REPO, "ecosystem/desktop"), stdio: ["ignore", "ignore", "inherit"], shell: true });
    console.log(`Installer: release/out/N3kCordManager-Setup-${version}.exe`);
}
