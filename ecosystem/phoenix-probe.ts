/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Starts Phoenix with a separate profile and reports what automation can see. Changes no plugin status.
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { TESTENV } from "./lib/paths.ts";
import { DiscordPhoenixAdapter } from "./lib/phoenix-adapter.ts";
import { backupShortcuts, diffSystemState, restoreShortcuts, snapshotSystemState } from "./lib/system-state.ts";

const before = snapshotSystemState();
backupShortcuts();
const client = new DiscordPhoenixAdapter();
try {
    await client.launch();
    let seen = { window: false } as ReturnType<typeof client.observe>;
    for (let i = 0; i < 10 && client.running; i++) {
        await sleep(2500);
        seen = client.observe(join(TESTENV, "phoenix.png"));
        if ((seen.elementCount ?? 0) > 8 || (seen.window && i > 5)) break;
    }
    console.log({ version: client.version, running: client.running, ...seen, elements: seen.elements?.filter(e => e.name && e.type !== "Text").map(e => `${e.type}: ${e.name}`) });
} finally {
    await client.close();
    console.log("shortcuts restored:", restoreShortcuts());
    console.log("outside changes:", diffSystemState(before, snapshotSystemState()));
}
