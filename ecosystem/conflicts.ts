/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Turns on every desktop plugin at once in a real client and records patches that only fail in combination.
// Each of these plugins loads cleanly alone, so anything reported here is an interaction. Usage: node ecosystem/conflicts.ts
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { CatalogEntry } from "./catalog.ts";
import { drainPatches } from "./drain-patches.ts";
import { DiscordClassicAdapter } from "./lib/classic-adapter.ts";
import { CATALOG_FILE, REPO } from "./lib/paths.ts";
import { backupShortcuts, restoreShortcuts } from "./lib/system-state.ts";

const catalog: CatalogEntry[] = JSON.parse(readFileSync(CATALOG_FILE, "utf8"));
const plugins = catalog.filter(p => ["all", "desktop", "discordDesktop"].includes(p.target)).map(p => p.id);

backupShortcuts();
const client = new DiscordClassicAdapter("conflicts", 21);
client.writeSettings(Object.fromEntries([...plugins, "ConsoleShortcuts"].map(id => [id, { enabled: true }])));
try {
    await client.launch();
    const ready = await client.waitFor("window.loadLazyChunks && document.querySelector('input[name=email]')", 30_000);
    if (!ready) throw new Error("Discord did not reach the login screen with every plugin on");
    const drained = await client.evaluate(drainPatches, 60_000);
    const warnings = client.logs.map(l => /Patch by (\S+) (had no effect|errored)[^:]*: ([\s\S]*)/.exec(l.text)).filter(m => !!m)
        .map(m => ({ plugin: m[1], problem: m[2], patch: m[3].split("\n")[0].slice(0, 200) }));
    const result = {
        testedAt: new Date().toISOString(), clientVersion: client.version, enabledTogether: plugins.length, reachedLogin: ready,
        unmatchedPatches: drained.left, patchWarnings: warnings,
        scope: "Signed-out client: covers loading and patching, not behaviour while chatting"
    };
    writeFileSync(join(REPO, "testing/conflicts.json"), JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify(result, null, 1));
} finally {
    await client.close();
    restoreShortcuts();
}
