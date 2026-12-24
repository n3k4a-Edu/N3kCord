/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Collects everything the desktop app ships in release/stage. Usage: node ecosystem/stage.ts [--installer]
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { createBundle } from "./lib/distribution.ts";
import { productInfo } from "./lib/product.ts";

const REPO = join(import.meta.dirname, ".."), STAGE = join(REPO, "release/stage"), OUT = join(REPO, "release/out");
const esbuild = createRequire(join(REPO, "package.json"))("esbuild");
const product = productInfo(), { version, vencordRevision } = product;

function build(target: string, ...flags: string[]) {
    execFileSync(process.execPath, ["--require=./scripts/suppressExperimentalWarnings.js", "scripts/build/build.mjs", ...flags],
        { cwd: REPO, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, VENCORD_REMOTE: product.releaseRepo || "Vencord/Vencord" } });
    mkdirSync(join(STAGE, target), { recursive: true });
    for (const f of readdirSync(join(REPO, "dist")).filter(f => /^(patcher|preload|renderer)\.(js|css)(\.LEGAL\.txt)?$/.test(f))) cpSync(join(REPO, "dist", f), join(STAGE, target, f));
}

rmSync(STAGE, { recursive: true, force: true });
// Vencord's updater follows the repository in VENCORD_REMOTE. Without a repository of our own it would
// replace this build with the official one, so it is only left on once this fork publishes releases.
build("build", "--standalone", ...product.releaseRepo ? [] : ["--disable-updater"]);
// Last, because it leaves dist/ in the state the campaign expects.
build("testbuild", "--dev");

await esbuild.build({ entryPoints: { campaign: "ecosystem/campaign.ts" }, absWorkingDir: REPO, bundle: true, platform: "node", format: "esm", target: "node22", outdir: STAGE, outExtension: { ".js": ".mjs" } });
await esbuild.build({ entryPoints: { main: "ecosystem/desktop/main.ts" }, absWorkingDir: REPO, bundle: true, platform: "node", format: "esm", target: "node22", external: ["electron"], outdir: "ecosystem/desktop/app", outExtension: { ".js": ".mjs" } });

for (const f of ["index.html", "app.js", "style.css"]) cpSync(join(REPO, "ecosystem/manager", f), join(STAGE, "manager", f));
cpSync(join(REPO, "ecosystem/sandbox/injector.js"), join(STAGE, "sandbox/injector.js"));
cpSync(join(REPO, "ecosystem/lib/window.ps1"), join(STAGE, "window.ps1"));
cpSync(join(REPO, "testing/catalog.json"), join(STAGE, "catalog.json"));
cpSync(join(REPO, "testing/reports/plugins"), join(STAGE, "reports"), { recursive: true, filter: f => !f.includes("screenshots") });
cpSync(join(REPO, "LICENSE"), join(STAGE, "LICENSE"));
cpSync(join(REPO, "docs/UPSTREAM_CREDITS.md"), join(STAGE, "UPSTREAM_CREDITS.md"));
writeFileSync(join(STAGE, "product.json"), JSON.stringify(product, null, 4));

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "vencord-build.json"), JSON.stringify(createBundle(join(STAGE, "build"), { version, vencordRevision, builtAt: new Date().toISOString() })));
console.log(`Staged Vencord ${version} on official Vencord ${vencordRevision.slice(0, 9)}`);

if (process.argv.includes("--installer")) {
    execFileSync("pnpm", ["exec", "electron-builder", "--win", "--publish", "never", `-c.extraMetadata.version=${version}`], { cwd: join(REPO, "ecosystem/desktop"), stdio: ["ignore", "ignore", "inherit"], shell: true });
    console.log(`Installer: release/out/VencordManager-Setup-${version}.exe`);
}
