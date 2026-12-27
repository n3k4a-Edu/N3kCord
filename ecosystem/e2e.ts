/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Drives the desktop app against a separate copy of Discord Classic, then starts that copy to prove the installed build loads.
// Usage: node ecosystem/e2e.ts [path to N3kCordManager.exe]
import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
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
for (const d of [SETTINGS, ...["local", "roaming", "electron"].map(d => join(ROOT, "phoenix", d))]) mkdirSync(d, { recursive: true });
// Start from an unmodified client.
if (existsSync(join(resources, "_app.asar"))) renameSync(join(resources, "_app.asar"), join(resources, "app.asar"));
const original = readFileSync(join(resources, "app.asar"));

const packaged = process.argv[2];
const electron = packaged ?? createRequire(join(REPO, "ecosystem/desktop/package.json"))("electron");
const children: ChildProcess[] = [];

async function open(file: string, args: string[], port: number, url: RegExp, env: NodeJS.ProcessEnv): Promise<Cdp> {
    children.push(spawn(file, [...args, `--remote-debugging-port=${port}`, "--disable-features=CalculateNativeWinOcclusion"], { stdio: "ignore", env: { ...process.env, ...env } }));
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

/** Only for people to look at. Windows does not draw a window that is minimized, and then there is no picture. */
const shot = (page: Cdp, name: string) => page.send("Page.captureScreenshot", { format: "png" }, 8000).then(
    ({ data }) => writeFileSync(join(ROOT, `${name}.png`), Buffer.from(data, "base64")),
    e => console.log(`--  No picture of ${name}: ${e.message}`));
const message = (text: string) => `document.querySelector('#message').textContent.includes(${JSON.stringify(text)})`;
const click = (page: Cdp, selector: string) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

const before = snapshotSystemState();
backupShortcuts();
try {
    const ui = await open(electron, packaged ? [] : [join(REPO, "ecosystem/desktop")], 9360, /^http:\/\/127\.0\.0\.1/,
        {
        VENCORD_FORK_HOME: HOME, VENCORD_FORK_DISCORD_ROOT: DISCORD, VENCORD_FORK_VENCORD_SETTINGS: SETTINGS,
        ...Object.fromEntries(["DISCORD_DATA_DIR", "LIBDISCORD_DATA_DIR", "LOCALAPPDATA"].map(name => [name, join(ROOT, "phoenix/local")])),
        ...Object.fromEntries(["DISCORD_ROAMING_DIR", "LIBDISCORD_ROAMING_DIR", "APPDATA"].map(name => [name, join(ROOT, "phoenix/roaming")])),
        DISCORD_USER_DATA_DIR: join(ROOT, "phoenix/electron"), DISCORD_DESKTOP_LOG_DIR: join(ROOT, "phoenix/logs"), DISCORD_CLIPS_DIR: join(ROOT, "phoenix/clips")
    });
    await until(ui, "document.querySelector('#installs .status')");
    await shot(ui, "home");

    const api = (path: string, body: object) => ui.evaluate(`fetch("/api/${path}", { method: "POST", headers: { "x-manager-token": sessionStorage.getItem("token") }, body: ${JSON.stringify(JSON.stringify(body))} }).then(r => r.json()).then(JSON.stringify)`, 120_000).then(JSON.parse);
    const custom = join(ROOT, "custom");
    rmSync(custom, { recursive: true, force: true });
    for (const [folder, code] of Object.entries({
        "_shared": "export const answer = 42;", "good": 'import { answer } from "../_shared";\nimport definePlugin from "@utils/types";\nexport default definePlugin({ name: "CustomTest", description: "", authors: [], start() { window.customTest = answer; } });'
    })) {
        mkdirSync(join(custom, folder), { recursive: true });
        writeFileSync(join(custom, folder, "index.ts"), code);
    }
    assert.deepEqual(await api("custom/add", { path: custom }), { added: ["CustomTest"], phoenix: [] });
    const working = JSON.parse(readFileSync(join(HOME, "state.json"), "utf8")).active;
    assert.match(working, /\.custom$/);
    console.log("ok  Custom plugins are built in");

    writeFileSync(join(custom, "good/index.ts"), 'import "./missing";\nimport definePlugin from "@utils/types";\nexport default definePlugin({ name: "CustomTest" });');
    assert.match((await api("custom/add", { path: custom })).error, /could not be built[\s\S]*missing/);
    assert.equal(JSON.parse(readFileSync(join(HOME, "state.json"), "utf8")).active, working);
    assert.match(readFileSync(join(HOME, "userplugins/good/index.ts"), "utf8"), /_shared/);
    console.log("ok  A plugin that does not build changes nothing");
    assert.deepEqual(await api("plugins", { id: "CustomTest", enabled: true }), {});
    await click(ui, "#refresh");
    await until(ui, "document.querySelector('[aria-label=\"Turn on CustomTest\"]:checked')");
    await shot(ui, "custom");

    await click(ui, "#installs input[value=browser]");
    await click(ui, "#prepare-browser");
    await until(ui, message("Follow the steps below"), 90);
    const extension = (file: string) => readFileSync(join(HOME, "browser-extension", file), "utf8");
    const manifest = () => JSON.parse(extension("manifest.json"));
    assert.ok(manifest().name === "N3kCord" && /\.custom$/.test(manifest().version_name) && extension("dist/Vencord.js").includes("CustomTest") && !extension("dist/Vencord.js").includes('name:"PasscodeLock"'));
    await shot(ui, "browser");
    await click(ui, "#editions input[value=arabic]");
    await until(ui, message("Changed to Vencord Arabic"), 90);
    assert.ok(/arabic/.test(manifest().version_name) && extension("dist/Vencord.js").includes('name:"PasscodeLock"'));
    // Something in the folder is in use, which must not stop the change for Discord
    const inUse = spawn("powershell", ["-NoProfile", "-Command", `$f=[IO.File]::Open('${join(HOME, "browser-extension/content.js")}','Open','Read','None'); 'open'; Start-Sleep 60`], { stdio: ["ignore", "pipe", "ignore"] });
    await new Promise(resolve => inUse.stdout.once("data", resolve));
    await click(ui, "#editions input[value=vencord]");
    await until(ui, message("could not be updated and stays as it was"), 90);
    assert.ok(/arabic/.test(manifest().version_name) && !/arabic/.test(JSON.parse(readFileSync(join(HOME, "state.json"), "utf8")).active));
    inUse.kill();
    await click(ui, "#prepare-browser");
    await until(ui, message("It is ready. Press"), 90);
    assert.ok(!/arabic/.test(manifest().version_name));
    await click(ui, "#editions input[value=arabic]");
    await until(ui, message("The browser extension is updated too"), 90);
    await click(ui, "#editions input[value=vencord]");
    await until(ui, message("Changed to Vencord."), 90);
    assert.deepEqual(await api("browser/remove", {}), {});
    assert.ok(!existsSync(join(HOME, "browser-extension")));
    await click(ui, "#installs input[value=classic]");
    console.log("ok  The extension for browsers is built, follows the edition and is removed");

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
    assert.match(await discord.evaluate("Vencord.Plugins.plugins.Settings.getInfoRows()[0]"), /N3kCord/);
    assert.equal(await discord.evaluate("Vencord.Plugins.isPluginEnabled('CustomTest') && (Vencord.Plugins.startPlugin(Vencord.Plugins.plugins.CustomTest), window.customTest)"), 42);
    console.log("ok  Installed build runs in Discord with the chosen plugin and the custom one");

    await ui.evaluate("location.hash = '#home'");
    await click(ui, "#uninstall");
    await until(ui, message("Quit Discord first"));
    console.log("ok  Uninstall refused while Discord runs");

    discord.close();
    spawn("taskkill", ["/pid", String(children.pop()!.pid), "/T", "/F"], { stdio: "ignore" });
    writeFileSync(join(HOME, "loader.js"), loader);
    // Its processes can need a while to end
    for (let i = 0; ; i++) {
        await sleep(2500);
        await click(ui, "#uninstall");
        if (await until(ui, message("Uninstalled."), 4).then(() => true, () => false)) break;
        if (i === 9) throw new Error(`Not uninstalled: ${await ui.evaluate("document.querySelector('#message').textContent")}`);
    }
    assert.ok(readFileSync(join(resources, "app.asar")).equals(original) && !existsSync(join(resources, "_app.asar")));
    console.log("ok  Uninstall gives back the original client");

    // Phoenix gets a profile of its own through the same variables the test adapter uses
    writeFileSync(join(custom, "phoenixTest.ts"), 'import { definePhoenixPlugin } from "@n3kcord/phoenix";\nexport default definePhoenixPlugin({ name: "PhoenixTest", description: "", authors: [], responses: /./, onResponse(response, context) { context.log(`saw ${response.route}`); } });');
    const added = await api("custom/add", { path: join(custom, "phoenixTest.ts") });
    assert.deepEqual(added, { added: [], phoenix: ["PhoenixTest"] });
    assert.match((await api("phoenix/set", { name: "CustomIdle", key: "idleTimeout", value: "soon" })).error, /Unknown/);
    for (const name of ["PhoenixTest", "MessageLogger"]) await api("phoenix/set", { name, key: "enabled", value: true });
    assert.deepEqual(await api("phoenix/open", {}), {});
    const manager = readFileSync(join(HOME, "manager.log"), "utf8");
    let sawTraffic = false;
    for (let i = 0; i < 40 && !sawTraffic; i++) {
        await sleep(500);
        sawTraffic = /saw \//.test(readFileSync(join(HOME, "manager.log"), "utf8").slice(manager.length));
    }
    const phoenix = await ui.evaluate("fetch('/api/state', { headers: { 'x-manager-token': sessionStorage.getItem('token') } }).then(r => r.json()).then(s => s.phoenix)");
    assert.ok(phoenix.running, "Phoenix is not running");
    assert.ok(sawTraffic, "Phoenix did not go through the engine");
    console.log("ok  Phoenix opens from the app, and a custom Phoenix plugin sees its traffic");

    for (const page of ["updates", "backups", "logs", "phoenix"]) {
        await ui.evaluate(`location.hash = '#${page}'`);
        await sleep(400);
        await shot(ui, page);
    }
    assert.ok(await ui.evaluate("document.querySelector('#versions').textContent.includes('Active')"));
    assert.ok(await ui.evaluate("document.querySelector('#log').textContent.includes('classic/install ok')"));
    console.log("ok  Versions and logs");
} finally {
    spawnSync("powershell", ["-NoProfile", "-Command", `Get-Process Discord -ErrorAction Ignore | Where-Object Path -like '${TESTENV}*phoenix-*' | Stop-Process -Force`]);
    for (const c of children) spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    await sleep(1500);
    restoreShortcuts();
    const changes = diffSystemState(before, snapshotSystemState());
    console.log(changes.length ? changes : "ok  Nothing changed outside the test folder");
    if (changes.length) process.exitCode = 1;
}
