/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Drives the desktop app against a separate copy of Discord Classic, then starts that copy to prove the installed build loads.
// Usage: node ecosystem/e2e.ts [path to VencordManager.exe]
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { type Cdp, connect, listTargets } from "./lib/cdp.ts";
import { prepareClassic } from "./lib/classic-adapter.ts";
import { REPO, TESTENV } from "./lib/paths.ts";
import { backupShortcuts, diffSystemState, restoreShortcuts, snapshotSystemState } from "./lib/system-state.ts";

const ROOT = join(TESTENV, "e2e"), DISCORD = join(ROOT, "Discord"), HOME = join(ROOT, "home"), SETTINGS = join(ROOT, "profile/Vencord/settings");
const { version, exe } = prepareClassic();
const app = join(DISCORD, `app-${version}`), resources = join(app, "resources");
if (!existsSync(app)) cpSync(join(exe, ".."), app, { recursive: true });
for (const d of [HOME, join(ROOT, "profile")]) rmSync(d, { recursive: true, force: true });
mkdirSync(SETTINGS, { recursive: true });
// Start from an unmodified client.
if (existsSync(join(resources, "_app.asar"))) renameSync(join(resources, "_app.asar"), join(resources, "app.asar"));
const original = readFileSync(join(resources, "app.asar"));

const packaged = process.argv[2];
const electron = packaged ?? createRequire(join(REPO, "ecosystem/desktop/package.json"))("electron");
const children: ChildProcess[] = [];

async function open(file: string, args: string[], port: number, url: RegExp, env: NodeJS.ProcessEnv): Promise<Cdp> {
    children.push(spawn(file, [...args, `--remote-debugging-port=${port}`], { stdio: "ignore", env: { ...process.env, ...env } }));
    for (let i = 0; i < 80; i++) {
        const target = (await listTargets(port).catch(() => [])).find(t => t.type === "page" && url.test(t.url));
        if (target) return connect(target.webSocketDebuggerUrl);
        await sleep(400);
    }
    throw new Error(`No window matching ${url}`);
}

async function until(page: Cdp, expression: string, seconds = 15) {
    for (let i = 0; i < seconds * 4; i++) {
        if (await page.evaluate(`!!(${expression})`).catch(() => false)) return;
        await sleep(250);
    }
    throw new Error(`Timed out: ${expression}. Message: ${await page.evaluate("document.querySelector('#message')?.textContent")}`);
}

const shot = async (page: Cdp, name: string) => writeFileSync(join(ROOT, `${name}.png`), Buffer.from((await page.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
const message = (text: string) => `document.querySelector('#message').textContent.includes(${JSON.stringify(text)})`;
const click = (page: Cdp, selector: string) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

const before = snapshotSystemState();
backupShortcuts();
try {
    const ui = await open(electron, packaged ? [] : [join(REPO, "ecosystem/desktop")], 9360, /^http:\/\/127\.0\.0\.1/,
        { VENCORD_FORK_HOME: HOME, VENCORD_FORK_DISCORD_ROOT: DISCORD, VENCORD_FORK_VENCORD_SETTINGS: SETTINGS });
    await until(ui, "document.querySelector('#classic dd')");
    await shot(ui, "home");

    await click(ui, "#install");
    await until(ui, message("Installed."));
    console.log("ok  Install button");

    await ui.evaluate("location.hash = '#plugins'");
    await until(ui, "document.querySelector('[aria-label=\"Turn on MessageLogger\"]')");
    await click(ui, '[aria-label="Turn on MessageLogger"]');
    await until(ui, message("MessageLogger is on"));
    assert.equal(JSON.parse(readFileSync(join(SETTINGS, "settings.json"), "utf8")).plugins.MessageLogger.enabled, true);
    await shot(ui, "plugins");
    console.log("ok  Plugin switch");

    // The archive under test is the installed one. Only the file it loads is wrapped, to keep this client in its sandbox.
    const loader = readFileSync(join(HOME, "loader.js"), "utf8");
    writeFileSync(join(HOME, "loader.js"), `require(${JSON.stringify(join(REPO, "ecosystem/sandbox/injector.js"))});`);
    const discord = await open(join(app, "Discord.exe"), ["--multi-instance"], 9361, /^https:\/\/discord\.com\//, {
        DISCORD_USER_DATA_DIR: join(ROOT, "profile/electron"), VENCORD_USER_DATA_DIR: join(SETTINGS, ".."),
        TESTENV_GUARD_LOG: join(ROOT, "guard.log"), TESTENV_PATCHER: join(HOME, "versions", JSON.parse(readFileSync(join(HOME, "state.json"), "utf8")).active, "patcher.js")
    });
    await until(discord, "window.Vencord?.Plugins?.isPluginEnabled('MessageLogger')", 25);
    assert.equal(await discord.evaluate("Vencord.Plugins.isPluginEnabled('ViewIcons')"), false);
    assert.match(await discord.evaluate("Vencord.Plugins.plugins.Settings.getInfoRows()[0]"), /fork: /);
    console.log("ok  Installed build runs in Discord with the chosen plugin on");

    await ui.evaluate("location.hash = '#home'");
    await click(ui, "#uninstall");
    await until(ui, message("Quit Discord first"));
    console.log("ok  Uninstall refused while Discord runs");

    discord.close();
    spawn("taskkill", ["/pid", String(children.pop()!.pid), "/T", "/F"], { stdio: "ignore" });
    await sleep(2500);
    writeFileSync(join(HOME, "loader.js"), loader);
    await click(ui, "#uninstall");
    await until(ui, message("Uninstalled."));
    assert.ok(readFileSync(join(resources, "app.asar")).equals(original) && !existsSync(join(resources, "_app.asar")));
    console.log("ok  Uninstall gives back the original client");

    for (const page of ["updates", "backups", "logs", "phoenix"]) {
        await ui.evaluate(`location.hash = '#${page}'`);
        await sleep(400);
        await shot(ui, page);
    }
    assert.ok(await ui.evaluate("document.querySelector('#versions').textContent.includes('Active')"));
    assert.ok(await ui.evaluate("document.querySelector('#log').textContent.includes('classic/install ok')"));
    console.log("ok  Versions and logs");
} finally {
    for (const c of children) spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    await sleep(1500);
    restoreShortcuts();
    const changes = diffSystemState(before, snapshotSystemState());
    console.log(changes.length ? changes : "ok  Nothing changed outside the test folder");
    if (changes.length) process.exitCode = 1;
}
