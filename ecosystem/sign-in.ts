/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Opens the first test client so a person can sign in to a test account. Usage: node ecosystem/sign-in.ts [--seconds 600]
// The session stays in .testenv/workers/w0. Credentials are typed into Discord's own window and never read here.
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import { DiscordClassicAdapter } from "./lib/classic-adapter.ts";
import { backupShortcuts, restoreShortcuts } from "./lib/system-state.ts";

const { values } = parseArgs({ options: { seconds: { type: "string", default: "600" } } });
const LOGGED_IN = "window.Vencord?.Webpack?.Common?.UserStore?.getCurrentUser?.()";

backupShortcuts();
const client = new DiscordClassicAdapter("w0");
client.writeSettings({ ConsoleShortcuts: { enabled: true } });
try {
    await client.launch();
    console.log("Sign in with a dedicated TEST account in the Discord window that just opened. Your own Discord is separate and can stay open.");
    if (await client.waitFor(LOGGED_IN, Number(values.seconds) * 1000)) {
        // Lets Discord write the session to disk before the client closes.
        await sleep(8000);
        console.log("Signed in. Run: node ecosystem/campaign.ts --signed-in --only <a few plugins>");
    } else {
        console.log("Nobody signed in before the time limit.");
        process.exitCode = 1;
    }
} finally {
    await client.close();
    restoreShortcuts();
}
