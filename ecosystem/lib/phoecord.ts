/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { promisify } from "node:util";

import { HOME } from "./paths.ts";
import { download, latestRelease } from "./releases.ts";

const REPO = "Nanda070/phoecord";
const run = promisify(execFile);

function reg(key: string, value: string) {
    try {
        return /REG_SZ\s+(.*)/.exec(execFileSync("reg", ["query", key, "/v", value], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))?.[1].trim().replace(/^"|"$/g, "") ?? null;
    } catch {
        return null;
    }
}

export function findPhoecord(): { exe: string; version: string | null; } | null {
    for (const root of ["HKCU", "HKLM"]) {
        const key = String.raw`${root}\Software\Microsoft\Windows\CurrentVersion\Uninstall\PhoeCord`;
        const dir = reg(key, "InstallLocation");
        if (dir && existsSync(join(dir, "phoecord.exe"))) return { exe: join(dir, "phoecord.exe"), version: reg(key, "DisplayVersion") };
    }
    return null;
}

export const latestPhoecord = () => latestRelease(REPO, /_x64-setup\.exe$/);

/** Downloads PhoeCord's own installer, checks it and opens it. The person completes the setup in its window. */
export async function installPhoecord() {
    const release = await latestPhoecord();
    const data = await download(release);
    const dir = join(HOME, "downloads"), file = join(dir, basename(release.name));
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, data);
    spawn(file, [], { detached: true, stdio: "ignore" }).unref();
    return release.tag;
}

function required() {
    const found = findPhoecord();
    if (!found) throw new Error("PhoeCord is not installed");
    return found.exe;
}

export const launchPhoenix = () => spawn(required(), ["launch"], { detached: true, stdio: "ignore" }).unref();

export async function importVencordSettings() {
    const { stdout, stderr } = await run(required(), ["import-vencord"], { timeout: 60_000, windowsHide: true });
    return (stdout + stderr).trim();
}
