/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Starts the isolated copy of Phoenix through the engine, with the real Discord behind it. Nobody signs in.
// The screenshot shows the sign-in QR code, so it stays in the test directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { startEngine } from "../phoenix/engine/index.ts";
import type { PhoenixPlugin } from "../phoenix/engine/types.ts";
import { plugins } from "../phoenix/plugins/index.ts";
import { PHOENIX_PROGRAMS, TESTENV } from "./lib/paths.ts";
import { DiscordPhoenixAdapter } from "./lib/phoenix-adapter.ts";
import { backupShortcuts, diffSystemState, restoreShortcuts, snapshotSystemState } from "./lib/system-state.ts";

// Phoenix waits up to about 20 seconds before it sends refused events again
const LIMIT_MS = 50_000;

/** Also what a less careful way to get into Phoenix's connections would change: trusted certificates and the proxy. */
const snapshot = () => ({
    ...snapshotSystemState(),
    ...Object.fromEntries([String.raw`HKCU\Software\Microsoft\SystemCertificates\Root\Certificates`, String.raw`HKLM\SOFTWARE\Microsoft\SystemCertificates\ROOT\Certificates`, String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings`]
        .map(key => [key, execFileSync("reg", ["query", key], { encoding: "utf8" })]))
});

const answers: string[] = [];
let events = "", eventCount = 0, isSentAgain = false;

/**
 * Before the sign-in Phoenix asks for little, and shows none of it. But it keeps its analytics events when Discord
 * refuses them, so a changed answer shows in what it does next: it sends the same events again. They are stopped here,
 * so Discord gets them once.
 */
const test: PhoenixPlugin = {
    name: "EngineTest", description: "", authors: [],
    requests: /^POST \/science$/,
    responses: /./,
    onRequest({ body }) {
        const text = JSON.stringify(body.events.map((event: any) => [event.type, event.properties?.client_uuid, event.properties?.client_track_timestamp]));
        if (events) {
            isSentAgain ||= text === events;
            return { status: 204, body: null };
        }
        events = text;
        eventCount = body.events.length;
    },
    onResponse(response) {
        const { method, route, status, body } = response;
        answers.push(`${status} ${method} ${route}${body?.page ? ` (${body.page.name})` : ""}`);
        if (route !== "/science") return;
        response.status = 429;
        response.body = { message: "You are being rate limited.", retry_after: 1, global: false };
    }
};

const all: PhoenixPlugin<any>[] = [test, ...plugins];
// NoTrack would answer the request that is used here
const enabled = Object.fromEntries(all.filter(({ name }) => name !== "NoTrack").map(({ name }) => [name, { enabled: true }]));
const logs: string[] = [];
const engine = await startEngine({ dir: join(TESTENV, "engine-certificates"), plugins: all, read: () => enabled, notify: title => logs.push(`notification of ${title}`), log: text => logs.push(text) });

const before = snapshot();
backupShortcuts();
const client = new DiscordPhoenixAdapter();
let names: string[] = [], changes: ReturnType<typeof diffSystemState> = [];
const isSignIn = () => ["Password", "Log In", "Log in with QR Code"].every(name => names.includes(name));
try {
    const end = Date.now() + LIMIT_MS;
    await client.launch({
        through: join(PHOENIX_PROGRAMS, "n3kcord-phoenix.exe"),
        env: { N3KCORD_PROXY: engine.proxy, N3KCORD_AUTHORITY: engine.certificate }
    });
    while (Date.now() < end && client.running && !(isSignIn() && isSentAgain)) {
        await sleep(1000);
        if (!isSignIn()) names = client.observe(join(TESTENV, "phoenix-engine.png")).elements?.map(({ name }) => name) ?? [];
    }
} finally {
    await client.close();
    engine.close();
    await sleep(1200);
    restoreShortcuts();
    changes = diffSystemState(before, snapshot());
}

console.log({ version: client.version, plugins: Object.keys(enabled).length, isSignIn: isSignIn(), answers, eventCount, isSentAgain, logs, changes });
assert.ok(isSignIn(), "Phoenix did not get to its sign-in screen");
assert.ok(answers.some(answer => /^200 GET .*\(Discord\)$/.test(answer)), "no answer of Discord came through");
assert.ok(answers.includes("204 POST /science"), "Discord did not take the events");
assert.ok(isSentAgain, "Phoenix did not react to the changed answer");
assert.deepEqual(logs, []);
assert.deepEqual(changes, []);
console.log("Phoenix works through the engine");
