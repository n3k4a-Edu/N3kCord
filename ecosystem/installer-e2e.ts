/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Presses the real buttons of the Vencord-style installer against a separate copy of Discord Classic.
// Needs a test build of the installer that downloads from 127.0.0.1:9377. Usage: node ecosystem/installer-e2e.ts <VencordInstaller.exe>
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { connect, listTargets } from "./lib/cdp.ts";
import { prepareClassic } from "./lib/classic-adapter.ts";
import { serveRelease } from "./lib/fake-release.ts";
import { REPO, TESTENV } from "./lib/paths.ts";
import { backupShortcuts, diffSystemState, restoreShortcuts, snapshotSystemState } from "./lib/system-state.ts";

const [installerExe] = process.argv.slice(2);
if (!installerExe) throw new Error("Pass the path of the test installer");
const ROOT = join(TESTENV, "e2e"), ROAMING = join(ROOT, "roaming"), DIST = join(ROAMING, "Vencord/dist");
const { version, exe } = prepareClassic();
const app = join(ROOT, "Discord", `app-${version}`), resources = join(app, "resources"), asar = join(resources, "app.asar");
if (!existsSync(app)) cpSync(join(exe, ".."), app, { recursive: true });
if (existsSync(join(resources, "_app.asar"))) renameSync(join(resources, "_app.asar"), asar);
rmSync(ROAMING, { recursive: true, force: true });
mkdirSync(ROAMING, { recursive: true });
const original = readFileSync(asar);

const env = { ...process.env, LOCALAPPDATA: ROOT, APPDATA: ROAMING };
const ps = (script: string, ...args: string[]) => execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(REPO, "ecosystem/lib", script), ...args], { encoding: "utf8" });
const children: ChildProcess[] = [];

async function screen(pid: number, text: string, name: string) {
    let names: string[] = [];
    for (let i = 0; i < 15; i++) {
        const seen = JSON.parse(ps("window.ps1", "-ProcessId", String(pid), "-Screenshot", join(ROOT, `${name}.png`)));
        names = (seen.elements ?? []).map((e: any) => e.name);
        if (names.some(n => n.includes(text))) return;
        await sleep(500);
    }
    throw new Error(`"${text}" did not appear. On screen: ${names.join(" | ")}`);
}
const press = (pid: number, name: string) => ps("invoke.ps1", "-ProcessId", String(pid), "-Name", name);

const before = snapshotSystemState();
backupShortcuts();
const release = await serveRelease(join(REPO, "release/stage/build"), "69557744");
try {
    const gui = spawn(installerExe, { env, stdio: "ignore" });
    children.push(gui);
    await sleep(2500);
    await screen(gui.pid!, "Install Vencord", "installer-1-start");
    press(gui.pid!, "Install Vencord");
    await screen(gui.pid!, "Vencord installed", "installer-2-installed");
    assert.ok(existsSync(join(resources, "_app.asar")) && readFileSync(asar, "latin1").includes("patcher.js"));
    for (const f of ["patcher.js", "preload.js", "renderer.js", "renderer.css"]) assert.ok(readFileSync(join(DIST, f)).equals(readFileSync(join(REPO, "release/stage/build", f))));
    console.log("ok  Install downloads this fork's build and patches Discord");

    // Only the loaded file is wrapped, so that this client stays in its sandbox.
    renameSync(join(DIST, "patcher.js"), join(DIST, "patcher.real.js"));
    writeFileSync(join(DIST, "patcher.js"), `require(${JSON.stringify(join(REPO, "ecosystem/sandbox/injector.js"))});`);
    const discord = spawn(join(app, "Discord.exe"), ["--multi-instance", "--remote-debugging-port=9362"], { stdio: "ignore", env: {
        ...process.env, DISCORD_USER_DATA_DIR: join(ROOT, "profile/electron"), VENCORD_USER_DATA_DIR: join(ROAMING, "Vencord"),
        TESTENV_GUARD_LOG: join(ROOT, "guard.log"), TESTENV_PATCHER: join(DIST, "patcher.real.js")
    } });
    children.push(discord);
    let row = "";
    for (let i = 0; i < 60 && !row; i++) {
        await sleep(500);
        const target = (await listTargets(9362).catch(() => [])).find(t => t.type === "page" && t.url.startsWith("https://discord.com/"));
        if (!target) continue;
        const page = await connect(target.webSocketDebuggerUrl);
        row = await page.evaluate("Vencord.Plugins.plugins.Settings.getInfoRows()[0]").catch(() => "");
        page.close();
    }
    assert.match(row, /fork: /);
    console.log(`ok  Discord starts with it: ${row}`);
    spawn("taskkill", ["/pid", String(discord.pid), "/T", "/F"], { stdio: "ignore" });
    await sleep(2000);
    renameSync(join(DIST, "patcher.real.js"), join(DIST, "patcher.js"));

    gui.kill();
    const again = spawn(installerExe, { env, stdio: "ignore" });
    children.push(again);
    await sleep(2500);
    await screen(again.pid!, "Uninstall Vencord", "installer-3-reopened");
    press(again.pid!, "Uninstall Vencord");
    await screen(again.pid!, "Vencord uninstalled", "installer-4-uninstalled");
    assert.ok(readFileSync(asar).equals(original) && !existsSync(join(resources, "_app.asar")));
    console.log("ok  Uninstall gives back the original client");
    assert.ok(release.requests.every(r => !/vencord\.dev/.test(r)));
} finally {
    for (const c of children) if (c.exitCode === null) spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    release.close();
    await sleep(1500);
    restoreShortcuts();
    const changes = diffSystemState(before, snapshotSystemState());
    console.log(changes.length ? changes : "ok  Nothing changed outside the test folder");
    if (changes.length) process.exitCode = 1;
}
