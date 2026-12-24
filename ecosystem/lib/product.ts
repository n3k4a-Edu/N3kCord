/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const readJson = (file: string) => JSON.parse(readFileSync(join(ROOT, file), "utf8"));

/** The fork's version always starts with the Vencord version it contains, for example 1.15.22-n3k.1. */
export function productInfo() {
    const { revision, releaseRepo } = readJson("ecosystem/product.json");
    const vencordVersion: string = readJson("package.json").version;
    // The newest official commit in this branch, not the fork's own commits.
    const base = execFileSync("git", ["merge-base", "HEAD", "refs/remotes/upstream/main"], { cwd: ROOT, encoding: "utf8" }).trim();
    return { releaseRepo: process.env.GITHUB_REPOSITORY ?? releaseRepo, vencordVersion, vencordRevision: base, vencordDate: new Date(execFileSync("git", ["show", "-s", "--format=%cI", base], { cwd: ROOT, encoding: "utf8" }).trim()).toISOString(), version: `${vencordVersion}-n3k.${revision}` };
}
