/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { CatalogEntry } from "../catalog.ts";
import { copyTree, removeTree } from "./files.ts";
import { CLASSICS, HOME, VENCORD_SETTINGS_DIR } from "./paths.ts";

/** The settings of the user's own Vencord install, never the test copy's. */
export const USER_SETTINGS = VENCORD_SETTINGS_DIR;
export const BACKUPS = join(HOME, "backups");

export const listBackups = (root = BACKUPS) => existsSync(root) ? readdirSync(root).filter(d => existsSync(join(root, d, "settings.json"))).sort().reverse() : [];

export function createBackup(source = USER_SETTINGS, root = BACKUPS) {
    if (!existsSync(join(source, "settings.json"))) throw new Error("No Vencord settings were found to back up");
    const name = new Date().toISOString().replace(/[:.]/g, "-");
    mkdirSync(root, { recursive: true });
    copyTree(source, join(root, name));
    return name;
}

/** Which Discords run now, by the ids in CLASSICS. All of them use the same Vencord settings. */
export function runningDiscords() {
    const paths = execFileSync("powershell", ["-NoProfile", "-Command",
        `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Process | Where-Object Name -in ${CLASSICS.map(({ exe }) => `'${exe}'`).join(", ")} | ForEach-Object Path`], { encoding: "utf8" }).toLowerCase().split(/\r?\n/);
    return CLASSICS.filter(({ root }) => paths.some(path => path.startsWith(`${root.toLowerCase()}\\`))).map(({ id }) => id);
}
export const isUserDiscordRunning = () => runningDiscords().length > 0;

/** Replaces the current settings with a backup. The current settings, if there are any, are backed up first. */
export function restoreBackup(name: string, target = USER_SETTINGS, root = BACKUPS) {
    if (!listBackups(root).includes(name)) throw new Error("Unknown backup");
    JSON.parse(readFileSync(join(root, name, "settings.json"), "utf8"));
    const safety = existsSync(join(target, "settings.json")) ? createBackup(target, root) : null;
    const staged = `${target}.restoring`, old = `${target}.replaced`;
    removeTree(staged);
    copyTree(join(root, name), staged);
    if (existsSync(target)) renameSync(target, old);
    renameSync(staged, target);
    removeTree(old);
    return safety;
}

const readSettings = (source: string) => existsSync(join(source, "settings.json")) ? JSON.parse(readFileSync(join(source, "settings.json"), "utf8")) : {};

export function enabledPlugins(source = USER_SETTINGS): Record<string, boolean> {
    return Object.fromEntries(Object.entries<any>(readSettings(source).plugins ?? {}).map(([id, s]) => [id, !!s.enabled]));
}

/** Turns plugins on or off, keeping each plugin's other settings. The previous settings are backed up first. */
export function setPlugins(changes: Record<string, boolean>, source = USER_SETTINGS, root = BACKUPS) {
    const settings = readSettings(source);
    if (existsSync(join(source, "settings.json"))) createBackup(source, root);
    settings.plugins ??= {};
    for (const [id, enabled] of Object.entries(changes)) settings.plugins[id] = { ...settings.plugins[id], enabled };
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, "settings.json.new"), JSON.stringify(settings, null, 4));
    renameSync(join(source, "settings.json.new"), join(source, "settings.json"));
}

/** Which of the user's enabled plugins exist on Phoenix. */
export function migrationReport(catalog: CatalogEntry[], source = USER_SETTINGS) {
    const file = join(source, "settings.json");
    if (!existsSync(file)) return null;
    const { plugins = {} } = JSON.parse(readFileSync(file, "utf8"));
    const byId = new Map(catalog.map(p => [p.id, p]));
    return Object.entries<any>(plugins).filter(([, s]) => s.enabled).map(([id]) => ({
        id, phoenix: byId.get(id)?.phoenix.classification ?? (id.endsWith("API") ? "Internal API" : "Not an official plugin")
    })).sort((a, b) => a.id.localeCompare(b.id, "en"));
}
