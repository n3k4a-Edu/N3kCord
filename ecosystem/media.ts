/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Records the pictures in docs/images from real, isolated sessions. Usage: node ecosystem/media.ts <installer|manager|test|classic>
// The clients run from C:\tmp\vencord-demo, so no personal path appears. The installer scene needs the test build (see installer-e2e.ts).
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { type Cdp, connect, listTargets } from "./lib/cdp.ts";
import { DiscordClassicAdapter, installedVersion } from "./lib/classic-adapter.ts";
import { serveRelease } from "./lib/fake-release.ts";
import { writeGif } from "./lib/gif.ts";
import { REPO, TESTENV } from "./lib/paths.ts";
import { backupShortcuts, restoreShortcuts } from "./lib/system-state.ts";

const scene = process.argv[2], DEMO = String.raw`C:\tmp\vencord-demo`, IMAGES = join(REPO, "docs/images"), FRAMES = join(TESTENV, "frames", scene);
rmSync(FRAMES, { recursive: true, force: true });
for (const d of [IMAGES, FRAMES, DEMO]) mkdirSync(d, { recursive: true });
const DISCORD = join(DEMO, "Discord"), realCopy = join(TESTENV, "e2e/Discord");
if (!existsSync(DISCORD)) symlinkSync(realCopy, DISCORD, "junction");
const phoenix = join(TESTENV, "Phoenix/phoenix-2.0.102170"), phoenixLink = join(realCopy, "phoenix-2.0.102170");
if (existsSync(phoenix) && !existsSync(phoenixLink)) symlinkSync(phoenix, phoenixLink, "junction");

const children: ChildProcess[] = [], frames: { png: string; ms: number; }[] = [];
const kill = (c: ChildProcess) => { if (c.exitCode === null) spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" }); };
const ps = (script: string, ...args: string[]) => execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(REPO, "ecosystem/lib", script), ...args], { encoding: "utf8" });

function resetDiscord() {
    const resources = join(realCopy, `app-${installedVersion(realCopy)}`, "resources");
    if (existsSync(join(resources, "_app.asar"))) renameSync(join(resources, "_app.asar"), join(resources, "app.asar"));
}

async function installer() {
    resetDiscord();
    const roaming = join(DEMO, "roaming");
    rmSync(roaming, { recursive: true, force: true });
    mkdirSync(roaming, { recursive: true });
    const release = await serveRelease(join(REPO, "release/stage/build"), "69557744");
    const gui = spawn(join(TESTENV, "inst/VencordInstallerTest.exe"), { env: { ...process.env, LOCALAPPDATA: DEMO, APPDATA: roaming }, stdio: "ignore" });
    children.push(gui);
    const shot = (name: string, ms: number) => {
        const png = join(FRAMES, `${name}.png`);
        ps("window.ps1", "-ProcessId", String(gui.pid), "-Screenshot", png);
        frames.push({ png, ms });
    };
    await sleep(3000);
    shot("start", 2200);
    ps("invoke.ps1", "-ProcessId", String(gui.pid), "-Name", "Install Vencord");
    await sleep(1200);
    shot("installed", 2800);
    await sleep(5000);
    ps("invoke.ps1", "-ProcessId", String(gui.pid), "-Name", "Uninstall Vencord");
    await sleep(1200);
    shot("uninstalled", 2200);
    release.close();
    copyFileSync(join(FRAMES, "start.png"), join(IMAGES, "installer.png"));
    copyFileSync(join(FRAMES, "installed.png"), join(IMAGES, "installer-done.png"));
    writeGif(join(IMAGES, "install.gif"), frames);
}

async function openManager() {
    const settings = join(DEMO, "settings");
    mkdirSync(settings, { recursive: true });
    if (scene === "manager") {
        rmSync(join(DEMO, "manager"), { recursive: true, force: true });
        writeFileSync(join(settings, "settings.json"), JSON.stringify({ plugins: Object.fromEntries(["ShowHiddenChannels", "ViewIcons", "MemberCount", "VcNarrator", "FixDiscordCss"].map(id => [id, { enabled: true }])) }));
        resetDiscord();
    }
    children.push(spawn(join(REPO, "release/out/win-unpacked/VencordManager.exe"), ["--remote-debugging-port=9370"], { stdio: "ignore", env: {
        ...process.env, VENCORD_FORK_HOME: join(DEMO, "manager"), VENCORD_FORK_DISCORD_ROOT: DISCORD, VENCORD_FORK_VENCORD_SETTINGS: settings
    } }));
    for (let i = 0; i < 60; i++) {
        await sleep(400);
        const target = (await listTargets(9370).catch(() => [])).find(t => t.type === "page" && t.url.startsWith("http://127.0.0.1"));
        if (!target) continue;
        const page = await connect(target.webSocketDebuggerUrl);
        for (let j = 0; j < 40; j++) { if (await page.evaluate("!!document.querySelector('#classic dd')").catch(() => false)) return page; await sleep(250); }
    }
    throw new Error("The manager did not open");
}

const save = async (page: Cdp, file: string, clip?: object) => writeFileSync(file, Buffer.from((await page.send("Page.captureScreenshot", { format: "png", clip })).data, "base64"));
async function frame(page: Cdp, ms: number, copy?: string) {
    const png = join(FRAMES, `${frames.length}.png`);
    await save(page, png);
    frames.push({ png, ms });
    if (copy) copyFileSync(png, join(IMAGES, copy));
}
const go = async (page: Cdp, hash: string) => { await page.evaluate(`location.hash = "#${hash}"`); await sleep(700); };
const click = async (page: Cdp, selector: string, wait = 900) => { await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); await sleep(wait); };
const find = (page: Cdp, text: string) => page.evaluate(`(() => { const s = document.querySelector("#search"); s.value = ${JSON.stringify(text)}; s.dispatchEvent(new Event("input")); })()`);
const flush = (name: string) => writeGif(join(IMAGES, name), frames.splice(0));

async function manager() {
    const page = await openManager();
    await click(page, "#install", 1500);
    await go(page, "plugins");
    await go(page, "home");
    await save(page, join(IMAGES, "manager-home.png"));

    await go(page, "plugins");
    await frame(page, 1500);
    await find(page, "MessageLogger");
    await sleep(300);
    await click(page, "tbody td button", 400);
    await frame(page, 1800);
    await click(page, '[aria-label="Turn on MessageLogger"]', 1500);
    await frame(page, 2800);
    flush("plugins.gif");
    await find(page, "");
    await click(page, "tbody tr:nth-child(4) td button", 500);
    await save(page, join(IMAGES, "manager-plugins.png"));

    await go(page, "phoenix");
    await save(page, join(IMAGES, "manager-phoenix.png"));

    await go(page, "backups");
    await frame(page, 1500);
    await click(page, "#backup", 1500);
    await frame(page, 2000);
    await page.evaluate("window.confirm = () => true");
    await click(page, "#backups li:last-child button", 2000);
    await frame(page, 2800);
    flush("backup-restore.gif");

    await go(page, "updates");
    await click(page, "#check", 4000);
    await save(page, join(IMAGES, "manager-updates.png"));
}

async function test() {
    const page = await openManager();
    await go(page, "tests");
    await save(page, join(IMAGES, "manager-tests.png"));
    await find(page, "oneko");
    await sleep(300);
    await click(page, "tbody td button", 300);
    await click(page, "tbody td.for-tests input", 300);
    await frame(page, 1600);
    await click(page, "#test-selected", 1500);
    await page.evaluate("document.querySelector('#run').open = true");
    await frame(page, 1800);
    for (let i = 0; i < 60; i++) {
        await sleep(1500);
        if (await page.evaluate("document.querySelector('#run summary').textContent.includes('Last test run')")) break;
    }
    await sleep(1500);
    await frame(page, 3500);
    flush("testing.gif");
}

async function classic() {
    const client = new DiscordClassicAdapter("media", 22);
    client.writeSettings({ ConsoleShortcuts: { enabled: true }, oneko: { enabled: true } });
    try {
        await client.launch();
        await client.waitFor("window.loadLazyChunks && document.querySelector('input[name=email]')", 30_000);
        await client.evaluate("Vencord.Plugins.startPlugin(Vencord.Plugins.plugins.oneko)");
        await client.waitFor("document.querySelector('#oneko')", 10_000);
        // Left part of the window only: the sign-in QR code is on the right.
        const clip = { x: 0, y: 0, width: 420, height: 560, scale: 1 };
        for (const [x, y] of [[330, 480], [60, 470], [150, 90]]) {
            await client.page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
            for (let i = 0; i < 14; i++) {
                const png = join(FRAMES, `${frames.length}.png`);
                await save(client.page, png, clip);
                frames.push({ png, ms: 200 });
                await sleep(140);
            }
        }
        flush("plugin-in-discord.gif");
    } finally {
        await client.close();
    }
}

backupShortcuts();
try {
    await ({ installer, manager, test, classic } as Record<string, () => Promise<void>>)[scene]();
    console.log(`${scene}: done`);
} finally {
    children.forEach(kill);
    await sleep(1500);
    restoreShortcuts();
}
