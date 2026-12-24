/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Negative control: proves the campaign can detect broken patches in the real client.
// One added patch matches no module, the other finds a module but its replacement matches nothing.
import { drainPatches } from "./drain-patches.ts";
import { DiscordClassicAdapter } from "./lib/classic-adapter.ts";
import { backupShortcuts, restoreShortcuts } from "./lib/system-state.ts";

backupShortcuts();
const client = new DiscordClassicAdapter("control", 20);
client.writeSettings({ ConsoleShortcuts: { enabled: true } });
try {
    await client.launch();
    if (!await client.waitFor("window.loadLazyChunks && document.querySelector('input[name=email], nav[class*=guilds]')", 30_000)) throw new Error("Client did not become ready");
    await client.evaluate(`Vencord.WebpackPatcher.patches.push(
        { plugin: "ControlMissing", find: "fork-control-no-such-module", replacement: [{ match: /x/, replace: "x" }] },
        { plugin: "ControlNoEffect", find: ".cssDebuggingEnabled", all: true, replacement: [{ match: /fork-control-no-such-code/, replace: "x" }] }
    )`);
    const result = await client.evaluate(drainPatches, 60_000);
    const missing = result.complete && result.left.some((p: any) => p.plugin === "ControlMissing");
    const noEffect = client.logs.some(l => l.text.includes("Patch by ControlNoEffect had no effect"));
    console.log({ modules: result.modules, missingPatchDetected: missing, noEffectPatchDetected: noEffect });
    process.exitCode = missing && noEffect ? 0 : 1;
} finally {
    await client.close();
    restoreShortcuts();
}
