/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Phoenix track: records what the latest PhoeCord release supports. Independent of Vencord updates.
// Usage: node ecosystem/sync-phoecord.ts [--check]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { getJson } from "./lib/releases.ts";

const FILE = join(import.meta.dirname, "data/phoecord-status.json");
type Row = { status: string; };

/** Reduces PhoeCord's plugin tables to one status word per plugin. */
export function parsePluginTable(markdown: string): Record<string, Row> {
    const plugins: Record<string, Row> = {};
    let section = "";
    for (const line of markdown.split(/\r?\n/)) {
        if (line.startsWith("## ")) section = line.slice(3).trim();
        const cells = line.startsWith("| ") ? line.slice(2).replace(/ \|$/, "").split(" | ") : [];
        const name = cells[0]?.trim();
        if (!name || name === "Plugin" || name === "Module" || plugins[name]) continue;
        if (section === "Removed" || section === "Archived") plugins[name] = { status: section.toLowerCase() };
        if (section === "Removed" || section === "Archived" || cells.length < 5) continue;
        const layer = cells[2], where = cells.slice(4).join(" | ").trim().toLowerCase();
        const status = layer.includes("⛔") ? "n/a" : layer.includes("♻") || where.startsWith("p.61: native") ? "replaced"
            : where.startsWith("partial") ? "partial" : where.startsWith("archived") ? "archived" : /^(done|✅)/.test(where) ? "done" : "planned";
        plugins[name] = { status };
    }
    return plugins;
}

if (import.meta.main) {
    const { tag_name: release } = await getJson("https://api.github.com/repos/Nanda070/phoecord/releases/latest");
    const res = await fetch(`https://raw.githubusercontent.com/Nanda070/phoecord/${encodeURIComponent(release)}/docs/PLUGINS.md`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`PhoeCord ${release} has no plugin list (${res.status})`);
    const plugins = parsePluginTable(await res.text());
    // A changed table layout must not silently turn every plugin into "Unsupported".
    if (Object.keys(plugins).length < 150) throw new Error(`Only ${Object.keys(plugins).length} plugins were recognised. PhoeCord's table layout has probably changed.`);

    const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { plugins: {} };
    const changed = [...new Set([...Object.keys(plugins), ...Object.keys(old.plugins)])].filter(n => plugins[n]?.status !== old.plugins[n]?.status)
        .map(n => `${n}: ${old.plugins[n]?.status ?? "new"} -> ${plugins[n]?.status ?? "gone"}`);
    console.log(`PhoeCord ${release} (recorded: ${old.release ?? "none"}). ${changed.length} status changes.`);
    if (changed.length) console.log(changed.join("\n"));
    if (process.argv.includes("--check")) process.exit(old.release === release && !changed.length ? 0 : 1);
    const sorted = Object.fromEntries(Object.entries(plugins).sort(([a], [b]) => a.localeCompare(b, "en")));
    writeFileSync(FILE, `${JSON.stringify({ source: "https://github.com/Nanda070/phoecord/blob/main/docs/PLUGINS.md", release, license: "GPL-3.0-or-later", plugins: sorted }, null, 2)}\n`);
}
