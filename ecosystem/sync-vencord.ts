/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Classic track: brings official Vencord changes into this fork on a review branch.
// Usage: node ecosystem/sync-vencord.ts [--skip-checks]
// Prints "up-to-date" or "branch=<name>". Never touches the branch it was started from.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const UPSTREAM = "upstream/main";

function fail(message: string): never {
    console.error(message);
    process.exit(1);
}

if (git("status", "--porcelain")) fail("Commit or stash your changes first");
if (spawnSync("git", ["var", "GIT_COMMITTER_IDENT"], { cwd: ROOT }).status) fail("Set git user.name and user.email first");

git("fetch", "--no-tags", "upstream", "main");
const incoming = git("rev-list", "--count", `HEAD..${UPSTREAM}`);
if (incoming === "0") {
    console.log("up-to-date");
    process.exit(0);
}

const start = git("rev-parse", "--abbrev-ref", "HEAD"), branch = `update/vencord-${git("rev-parse", "--short=9", UPSTREAM)}`;
const log = git("log", "--format=- %s", "-100", `HEAD..${UPSTREAM}`);
const plugins = [...new Set(git("diff", "--name-only", `HEAD...${UPSTREAM}`, "--", "src/plugins").split("\n").map(f => f.split("/")[2]).filter(Boolean))];

const versionAt = (ref: string) => JSON.parse(git("show", `${ref}:package.json`)).version;
// The first N3kCord on a new Vencord version is number 1
const isNewVersion = versionAt(UPSTREAM) !== versionAt("HEAD");

git("switch", "-c", branch);
if (spawnSync("git", ["merge", "--no-ff", "--no-commit", UPSTREAM], { cwd: ROOT }).status) {
    const conflicts = git("diff", "--name-only", "--diff-filter=U");
    git("merge", "--abort");
    git("switch", start);
    git("branch", "-D", branch);
    fail(`Vencord changed files that this fork also changed. Merge by hand:\n${conflicts}`);
}

const productFile = join(ROOT, "ecosystem/product.json");
const product = JSON.parse(readFileSync(productFile, "utf8"));
writeFileSync(productFile, `${JSON.stringify({ ...product, revision: isNewVersion ? 1 : product.revision + 1 }, null, 4)}\n`);
git("add", "ecosystem/product.json");
git("commit", "-m", `Merge ${incoming} official Vencord changes`, "-m", log);

if (!process.argv.includes("--skip-checks")) {
    const pnpm = (...args: string[]) => {
        if (spawnSync("pnpm", args, { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" }).status) fail(`"pnpm ${args.join(" ")}" failed on ${branch}. The branch was kept so you can fix it.`);
    };
    pnpm("install", "--frozen-lockfile");
    pnpm("test:ts");
    pnpm("lint");
    execFileSync(process.execPath, ["ecosystem/catalog.ts"], { cwd: ROOT, stdio: "inherit" });
    execFileSync(process.execPath, ["ecosystem/report.ts"], { cwd: ROOT, stdio: "inherit" });
    execFileSync(process.execPath, ["ecosystem/site.ts"], { cwd: ROOT, stdio: "inherit" });
    pnpm("fmt");
    // The app's files need the Phoenix launcher, which only Windows builds. Elsewhere the checks of the pull request do that
    if (process.platform === "win32") execFileSync(process.execPath, ["ecosystem/stage.ts"], { cwd: ROOT, stdio: "inherit" });
    else pnpm("build", "--standalone");
    git("add", "testing", "docs");
    if (git("diff", "--cached", "--name-only")) git("commit", "-m", "Update plugin catalog and reports");
}

console.log(`Official changes: ${incoming}. Plugins changed: ${plugins.join(", ") || "none"}`);
console.log(`branch=${branch}`);
