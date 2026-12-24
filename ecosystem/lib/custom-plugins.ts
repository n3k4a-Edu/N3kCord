/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { copyTree, removeTree } from "./files.ts";
import { HOME } from "./paths.ts";

/** Vencord calls these userplugins. They are compiled into the build, so they stay on this computer. */
export const CUSTOM_PLUGINS = join(HOME, "userplugins");

const SKIP = new Set(["node_modules", ".git"]);
const NAME = /definePlugin\(\{\s*(?:["'])?name(?:["'])?:\s*(["'`])(.+?)\1/;

function entryOf(path: string) {
    if (statSync(path).isFile()) return /\.tsx?$/.test(path) ? path : null;
    return ["index.ts", "index.tsx"].map(f => join(path, f)).find(existsSync) ?? null;
}

function pluginName(path: string) {
    const entry = entryOf(path);
    return entry && NAME.exec(readFileSync(entry, "utf8"))?.[2] || null;
}

// Vencord ignores folders that start with "_". Plugins use them for code they share.
const isShared = (path: string) => basename(path).startsWith("_") && statSync(path).isDirectory();

/** The plugins in a chosen folder: the folder itself, or every plugin directly inside it. */
function findPlugins(source: string) {
    if (pluginName(source)) return [source];
    if (!statSync(source).isDirectory()) return [];
    const inside = readdirSync(source).filter(f => !SKIP.has(f) && !f.startsWith(".")).map(f => join(source, f));
    const plugins = inside.filter(pluginName);
    return plugins.length ? [...plugins, ...inside.filter(isShared)] : [];
}

export const hasCustomPlugins = (source: string) => findPlugins(resolve(source)).length > 0;

export function listCustomPlugins(root = CUSTOM_PLUGINS) {
    if (!existsSync(root)) return [];
    return readdirSync(root).map(folder => ({ folder, name: pluginName(join(root, folder)) }))
        .filter((p): p is { folder: string; name: string; } => !!p.name).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** Copies plugins from a file, a plugin folder, or a folder of plugins. Existing ones with the same folder name are replaced. */
export function addCustomPlugins(source: string, root = CUSTOM_PLUGINS) {
    source = resolve(source);
    const found = findPlugins(source);
    if (!found.length) throw new Error("No Vencord plugin was found there. Choose a folder with an index.ts or index.tsx that calls definePlugin, or a folder of such folders.");
    mkdirSync(root, { recursive: true });
    for (const path of found) {
        const target = join(root, basename(path));
        removeTree(target);
        copyTree(path, target, f => !SKIP.has(basename(f)));
    }
    return found.filter(p => !isShared(p)).map(p => pluginName(p)!);
}

export function removeCustomPlugin(folder: string, root = CUSTOM_PLUGINS) {
    if (!listCustomPlugins(root).some(p => p.folder === folder)) throw new Error("Unknown plugin");
    removeTree(join(root, folder));
    if (!listCustomPlugins(root).length) removeTree(root);
}
