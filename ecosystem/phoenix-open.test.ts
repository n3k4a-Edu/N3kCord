/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

// Stands in for the launcher and for Phoenix: it prints its own process id, stays for a moment and ends
const LAUNCHER = `public class Program { public static void Main() {
    System.IO.File.WriteAllText(System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, "proxy.txt"), System.Environment.GetEnvironmentVariable("N3KCORD_PROXY"));
    System.Console.WriteLine(System.Diagnostics.Process.GetCurrentProcess().Id); System.Threading.Thread.Sleep(1500); } }`;

const isOpen = (port: number) => new Promise<boolean>(resolve => {
    const socket = connect(port, "127.0.0.1", () => { socket.destroy(); resolve(true); });
    socket.on("error", () => resolve(false));
});

test("the engine and its plugins end with Phoenix, also while the app stays open", { skip: process.platform !== "win32" }, async t => {
    const dir = mkdtempSync(join(tmpdir(), "n3kcord-")), programs = join(dir, "phoenix"), discord = join(dir, "Discord");
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
    mkdirSync(programs);
    mkdirSync(join(discord, "phoenix-1.0.0"), { recursive: true });
    writeFileSync(join(discord, "phoenix-1.0.0", "Discord.exe"), "");
    writeFileSync(join(dir, "product.json"), "{}");
    execFileSync("powershell", ["-NoProfile", "-Command", "Add-Type -TypeDefinition $env:CODE -OutputType ConsoleApplication -OutputAssembly $env:FILE"], { env: { ...process.env, CODE: LAUNCHER, FILE: join(programs, "n3kcord-phoenix.exe") } });
    Object.assign(process.env, { VENCORD_FORK_RES: dir, VENCORD_FORK_HOME: join(dir, "home"), VENCORD_FORK_DISCORD_ROOT: discord });

    const { closeEngine, openPhoenix, phoenixState, useOverlay } = await import("./lib/phoenix.ts");
    t.after(closeEngine);
    useOverlay({ show() { }, hide() { }, clear() { }, follow() { } });
    await openPhoenix(() => { }, () => { });
    const port = Number(new URL(readFileSync(join(programs, "proxy.txt"), "utf8")).port);
    assert.ok(phoenixState().running);
    assert.ok(await isOpen(port));
    while (phoenixState().running) await sleep(100);
    await sleep(300);
    assert.equal(await isOpen(port), false);
});
