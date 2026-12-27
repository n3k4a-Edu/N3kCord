/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Vencord's own extension, with the edition's plugins. The browser loads it from a folder that stays in the same place,
// so an update only has to replace the files.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { type Edition, editionOf } from "./editions.ts";
import { discard, moveTree, removeTree } from "./files.ts";
import { HOME, LOGO_PNG, REPO } from "./paths.ts";

export type ExtensionFiles = Record<string, Uint8Array>;

const FOLDER = join(HOME, "browser-extension");
const PREVIOUS = `${FOLDER}.previous`;

/** Reads what Vencord's build script made, and gives it this project's name, so that nobody takes it for the official extension. */
export function readExtension(dist: string, version: string, vencordVersion: string, licenses: string): ExtensionFiles {
    const from = join(dist, "chromium-unpacked"), files: ExtensionFiles = {};
    for (const entry of readdirSync(from, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = join(entry.parentPath, entry.name);
        files[file.slice(from.length + 1).replaceAll("\\", "/")] = readFileSync(file);
    }
    const manifest = {
        ...JSON.parse(Buffer.from(files["manifest.json"]).toString()),
        name: "N3kCord",
        description: "Vencord with plugins from N3kCord, for Discord in the browser. Not the official Vencord extension",
        author: "n3k4a-Edu",
        homepage_url: "https://github.com/n3k4a-Edu/N3kCord",
        // Browsers only take numbers there
        version: `${vencordVersion}.${/n3k\.(\d+)/.exec(version)![1]}`,
        version_name: version
    };
    return {
        ...files,
        "manifest.json": Buffer.from(JSON.stringify(manifest, null, 4)),
        "icon.png": readFileSync(LOGO_PNG),
        "LICENSE.txt": readFileSync(join(REPO, "LICENSE")),
        "THIRD_PARTY_LICENSES.txt": Buffer.from(`${readFileSync(join(dist, "extension.js.LEGAL.txt"), "utf8").trim()}\n\n\n${licenses}`)
    };
}

export function extensionState(): { version: string | null; edition: Edition; path: string; } {
    const manifest = join(FOLDER, "manifest.json"), version = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")).version_name : null;
    return { version, edition: editionOf(version), path: FOLDER };
}

/** Brings the files back that a run that was cut off had put aside. */
export async function recoverExtension() {
    if (existsSync(FOLDER)) await discard(PREVIOUS);
    else if (existsSync(PREVIOUS)) await moveTree(PREVIOUS, FOLDER);
}

/** Puts the files where the browser looks for them. The ones from before stay if that fails. */
export async function saveExtension(files: ExtensionFiles) {
    await recoverExtension();
    mkdirSync(HOME, { recursive: true });
    const next = mkdtempSync(join(HOME, "build-"));
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(dirname(join(next, name)), { recursive: true });
        writeFileSync(join(next, name), content);
    }
    try {
        if (existsSync(FOLDER)) await moveTree(FOLDER, PREVIOUS);
        try {
            await moveTree(next, FOLDER);
        } catch (e) {
            if (existsSync(PREVIOUS)) await moveTree(PREVIOUS, FOLDER);
            throw e;
        }
    } finally {
        await discard(next);
    }
    await discard(PREVIOUS);
}

export const removeExtension = () => removeTree(FOLDER);
