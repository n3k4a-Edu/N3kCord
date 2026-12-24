/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { TESTENV } from "./paths.ts";

const REG_KEYS = [
    String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`,
    String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`,
    String.raw`HKCU\Software\Classes\discord`,
    String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Discord`
];

const SHORTCUT_DIRS = [
    join(process.env.USERPROFILE!, "Desktop"),
    join(process.env.USERPROFILE!, "Desktop/Desktop"),
    join(process.env.APPDATA!, "Microsoft/Windows/Start Menu/Programs"),
    join(process.env.APPDATA!, "Microsoft/Windows/Start Menu/Programs/Discord Inc"),
    join(process.env.APPDATA!, "Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar")
];

const listShortcuts = () => SHORTCUT_DIRS.filter(existsSync)
    .flatMap(dir => readdirSync(dir).filter(f => /(discord|vencord).*\.lnk$/i.test(f)).map(f => join(dir, f)));

const BACKUP = join(TESTENV, "shortcut-backup.json");

/**
 * Backs shortcuts up to disk before clients start. If a run is killed, the next one repairs from the same backup.
 * A shortcut is only touched when it points into the test directory.
 */
export function backupShortcuts() {
    restoreShortcuts();
    mkdirSync(TESTENV, { recursive: true });
    writeFileSync(BACKUP, JSON.stringify(Object.fromEntries(listShortcuts().map(f => [f, readFileSync(f, "base64")]))));
}

export function restoreShortcuts() {
    if (!existsSync(BACKUP)) return [];
    const saved: Record<string, string> = JSON.parse(readFileSync(BACKUP, "utf8"));
    const marker = Buffer.from(TESTENV, "utf16le");
    const repaired: string[] = [];
    for (const file of listShortcuts()) {
        if (!readFileSync(file).includes(marker)) continue;
        if (saved[file]) writeFileSync(file, Buffer.from(saved[file], "base64"));
        else rmSync(file);
        repaired.push(file);
    }
    return repaired;
}

function queryRegistry(key: string) {
    try {
        return execFileSync("reg", ["query", key, "/s"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
            .split(/\r?\n/).filter(l => /discord/i.test(l)).join("\n");
    } catch {
        return "";
    }
}

/** Discord-related state outside the test directory. Equal snapshots before and after a run mean nothing leaked. */
export function snapshotSystemState(): Record<string, string> {
    const state: Record<string, string> = {};
    for (const key of REG_KEYS) state[key] = queryRegistry(key);

    for (const file of listShortcuts()) state[file] = createHash("sha256").update(readFileSync(file)).digest("hex");
    for (const root of [process.env.LOCALAPPDATA!, process.env.APPDATA!]) {
        state[root] = readdirSync(root).filter(d => /discord|vencord|phoenix|phoecord/i.test(d)).join("\n");
    }
    return state;
}

export function diffSystemState(before: Record<string, string>, after: Record<string, string>) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]).map(k => ({ key: k, before: before[k], after: after[k] }));
}
