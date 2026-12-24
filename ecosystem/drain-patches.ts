/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Requires modules as chunks arrive and stops as soon as every patch has landed.
export const drainPatches = `(async () => {
    const { wreq } = Vencord.Webpack, seen = new Set();
    const left = () => Vencord.WebpackPatcher.patches.filter(p => !p.all);
    const requireNew = () => { for (const id in wreq.m) if (!seen.has(id)) { seen.add(id); try { wreq(id); } catch { } } };
    requireNew();
    let complete = false;
    if (left().length) {
        wreq.f.css = () => { };
        const all = loadLazyChunks().then(() => complete = true);
        while (!complete && left().length) { await Promise.race([all, new Promise(r => setTimeout(r, 300))]); requireNew(); }
    }
    return { complete, modules: seen.size, left: left().map(p => ({ plugin: p.plugin, find: String(p.find) })) };
})()`;
