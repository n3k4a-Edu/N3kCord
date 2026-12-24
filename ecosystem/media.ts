/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Records the pictures in docs/images from real, isolated sessions. Usage: node ecosystem/media.ts <manager|test|classic|phoenix>
// The clients run from C:\tmp\vencord-demo, so no personal path appears.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { startEngine } from "../phoenix/engine/index.ts";
import { plugins } from "../phoenix/plugins/index.ts";
import { type Cdp, connect, listTargets } from "./lib/cdp.ts";
import { DiscordClassicAdapter, installedVersion } from "./lib/classic-adapter.ts";
import { discard } from "./lib/files.ts";
import { writeGif } from "./lib/gif.ts";
import { PHOENIX_PROGRAMS, REPO, TESTENV } from "./lib/paths.ts";
import { DiscordPhoenixAdapter } from "./lib/phoenix-adapter.ts";
import { backupShortcuts, restoreShortcuts } from "./lib/system-state.ts";

const scene = process.argv[2], DEMO = String.raw`C:\tmp\vencord-demo`, IMAGES = join(REPO, "docs/images"), FRAMES = join(TESTENV, "frames", scene);
rmSync(FRAMES, { recursive: true, force: true });
for (const d of [IMAGES, FRAMES]) mkdirSync(d, { recursive: true });
// C:\tmp is writable by other accounts, so every scene starts from a new folder that only this user can change.
await discard(DEMO);
mkdirSync(DEMO);
execFileSync("icacls", [DEMO, "/inheritance:r", "/grant:r", `${process.env.USERDOMAIN}\\${process.env.USERNAME}:(OI)(CI)F`], { stdio: "ignore" });
const DISCORD = join(DEMO, "Discord"), realCopy = join(TESTENV, "e2e/Discord");
symlinkSync(realCopy, DISCORD, "junction");
const phoenixCopy = join(TESTENV, "Phoenix/phoenix-2.0.102170"), phoenixLink = join(realCopy, "phoenix-2.0.102170");
if (existsSync(phoenixCopy) && !existsSync(phoenixLink)) symlinkSync(phoenixCopy, phoenixLink, "junction");

const children: ChildProcess[] = [], frames: { png: string; ms: number; }[] = [];
const kill = (c: ChildProcess) => { if (c.exitCode === null) spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" }); };

function resetDiscord() {
    const resources = join(realCopy, `app-${installedVersion(realCopy)}`, "resources");
    if (existsSync(join(resources, "_app.asar"))) renameSync(join(resources, "_app.asar"), join(resources, "app.asar"));
}

async function openManager() {
    const settings = join(DEMO, "settings");
    mkdirSync(settings, { recursive: true });
    if (scene === "manager") {
        writeFileSync(join(settings, "settings.json"), JSON.stringify({ plugins: Object.fromEntries(["ShowHiddenChannels", "ViewIcons", "MemberCount", "VcNarrator", "FixDiscordCss"].map(id => [id, { enabled: true }])) }));
        resetDiscord();
    }
    // The app's own server and page, shown by a hidden Edge
    const server = spawn(process.execPath, [join(REPO, "ecosystem/manager/dev.ts")], { stdio: ["ignore", "pipe", "ignore"], env: {
        ...process.env, VENCORD_FORK_RES: join(REPO, "release/stage"), VENCORD_FORK_HOME: join(DEMO, "manager"), VENCORD_FORK_DISCORD_ROOT: DISCORD, VENCORD_FORK_VENCORD_SETTINGS: settings
    } });
    children.push(server);
    const [printed] = await once(server.stdout, "data"), url = /http:\S+/.exec(String(printed))![0];
    const edge = join(process.env["ProgramFiles(x86)"]!, "Microsoft/Edge/Application/msedge.exe");
    children.push(spawn(edge, ["--headless", `--user-data-dir=${join(DEMO, "edge")}`, "--remote-debugging-port=9370", "--window-size=1180,800", "--force-dark-mode", url], { stdio: "ignore" }));
    for (let i = 0; i < 60; i++) {
        await sleep(400);
        const target = (await listTargets(9370).catch(() => [])).find(t => t.type === "page" && t.url.startsWith("http://127.0.0.1"));
        if (!target) continue;
        const page = await connect(target.webSocketDebuggerUrl);
        await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
        for (let j = 0; j < 40; j++) { if (await page.evaluate("!!document.querySelector('#installs .status')").catch(() => false)) return page; await sleep(250); }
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
    const mine = join(DEMO, "my-plugins"), api = (path: string, body: object) => page.evaluate(`fetch("/api/${path}", { method: "POST", headers: { "x-manager-token": sessionStorage.getItem("token") }, body: ${JSON.stringify(JSON.stringify(body))} }).then(r => r.json())`, 120_000);
    for (const name of ["QuietHours", "TabColors", "WeekendMode"]) {
        mkdirSync(join(mine, name), { recursive: true });
        writeFileSync(join(mine, name, "index.ts"), `import definePlugin from "@utils/types";\nexport default definePlugin({ name: "${name}", description: "", authors: [] });`);
    }
    await sleep(1500);
    await frame(page, 2200);
    // The button opens a Windows folder dialog, which a recording cannot answer
    const { error } = await api("custom/add", { path: mine });
    if (error) throw new Error(error);
    await click(page, "#refresh", 3000);
    await frame(page, 2200);
    for (const name of ["QuietHours", "WeekendMode"]) await click(page, `[aria-label="Turn on ${name}"]`, 3500);
    await frame(page, 1800);
    await click(page, "#install", 3500);
    await frame(page, 3200);
    flush("custom-plugins.gif");
    await save(page, join(IMAGES, "manager-home.png"));

    await go(page, "plugins");
    await frame(page, 1500);
    await find(page, "MessageLogger");
    await sleep(300);
    await click(page, "tbody td button", 400);
    await frame(page, 1800);
    await click(page, '[aria-label="Turn on MessageLogger"]', 3500);
    await frame(page, 2800);
    flush("plugins.gif");
    await find(page, "");
    await click(page, "tbody tr:nth-child(4) td button", 500);
    await save(page, join(IMAGES, "manager-plugins.png"));

    await api("phoenix/copy", {});
    await click(page, "#refresh", 3000);
    await go(page, "phoenix");
    await save(page, join(IMAGES, "manager-phoenix.png"));

    await go(page, "backups");
    await frame(page, 1500);
    await click(page, "#backup", 3000);
    await frame(page, 2000);
    await page.evaluate("window.confirm = () => true");
    await click(page, "#backups li:last-child button", 4000);
    await frame(page, 2800);
    flush("backup-restore.gif");

    await go(page, "updates");
    await click(page, "#check", 6000);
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

async function phoenix() {
    const enabled = Object.fromEntries(plugins.map(p => [p.name, { enabled: true }]));
    const engine = await startEngine({ dir: join(TESTENV, "engine-certificates"), plugins, read: () => enabled, notify() { }, log() { } });
    const client = new DiscordPhoenixAdapter(), png = join(IMAGES, "phoenix.png");
    try {
        await client.launch({ through: join(PHOENIX_PROGRAMS, "n3kcord-phoenix.exe"), env: { N3KCORD_PROXY: engine.proxy, N3KCORD_AUTHORITY: engine.certificate } });
        // Only the left part, because the sign-in QR code is on the right
        for (let i = 0, count = 0; i < 20 && count < 20; i++) {
            await sleep(1500);
            count = client.observe(png, 730).elementCount ?? 0;
        }
    } finally {
        await client.close();
        engine.close();
    }
}

backupShortcuts();
try {
    await ({ manager, test, classic, phoenix } as Record<string, () => Promise<void>>)[scene]();
    console.log(`${scene}: done`);
} finally {
    children.forEach(kill);
    await sleep(1500);
    restoreShortcuts();
    await discard(DEMO);
}
