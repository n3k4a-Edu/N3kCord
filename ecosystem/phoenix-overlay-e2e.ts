/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Puts the overlay over the isolated copy of Phoenix and measures that it stays exactly there. Nobody signs in.
// The pictures leave out the right part with the sign-in QR code, and stay in the test directory.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import { startEngine } from "../phoenix/engine/index.ts";
import { buildOverlay } from "../phoenix/overlay/build.ts";
import { PHOENIX_PROGRAMS, REPO, TESTENV } from "./lib/paths.ts";
import { DiscordPhoenixAdapter } from "./lib/phoenix-adapter.ts";
import { backupShortcuts, diffSystemState, restoreShortcuts, snapshotSystemState } from "./lib/system-state.ts";

const LIMIT_MS = 50_000;
const DIR = join(TESTENV, "overlay");
const BACKGROUND = "2b2d31";
/** Phoenix keeps here where its window was, and also that it was minimised. The next test needs it as it was before. */
const PREFERENCES = join(TESTENV, "phoenix-profile/local/device_prefs.json");
const LAUNCHER = join(PHOENIX_PROGRAMS, "n3kcord-phoenix.exe");
const esbuild = createRequire(join(REPO, "package.json"))("esbuild");

interface State {
    phoenix: number[]; overlay: number[]; pointer: number[]; dpi: number; displays?: number[][]; lags?: number[]; color?: string; isOwn?: boolean; style: number;
    isMinimised: boolean; isVisible: boolean; isTopmost: boolean; hasFocus: boolean; isClickedThrough: boolean;
    phoenixDepth: number; overlayDepth: number; coverDepth: number;
}

// The part of the app that has the overlay. The launcher joins the Phoenix that the adapter started.
const APP = `
    import { spawn } from "node:child_process";
    import { writeFileSync } from "node:fs";
    import { createInterface } from "node:readline";
    import { app, BrowserWindow, screen } from "electron";
    import { createOverlay } from "./phoenix/overlay/index.ts";

    app.setPath("userData", ${JSON.stringify(join(DIR, "profile"))});
    app.on("window-all-closed", () => { });
    let overlay;
    const calls = {
        follow(pid) {
            const launcher = spawn(${JSON.stringify(LAUNCHER)}, ["--follow", pid], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
            const lines = createInterface({ input: launcher.stdout });
            let isFirst = true;
            lines.on("line", line => { if (!isFirst) process.send({ place: line }); isFirst = false; });
            lines.once("line", () => overlay.follow(launcher, lines));
            launcher.on("exit", code => process.send({ ended: code }));
        },
        show: (plugin, item) => overlay.show(plugin, item),
        hide: (plugin, id) => overlay.hide(plugin, id),
        clear: plugin => overlay.clear(plugin),
        window: () => BrowserWindow.getAllWindows().map(w => String(w.getNativeWindowHandle().readBigUInt64LE()))[0] ?? null,
        page: () => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(\`({
            visibility: document.visibilityState, size: [innerWidth, innerHeight], scale: devicePixelRatio,
            boxes: [...document.querySelectorAll(".item, .cat")].map(e => { const r = e.getBoundingClientRect(); return { text: e.textContent, pose: e.dataset.pose, box: [r.x, r.y, r.width, r.height] }; }) })\`),
        async picture(file) { writeFileSync(file, (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG()); }
    };
    app.whenReady().then(() => {
        overlay = createOverlay(${JSON.stringify(DIR)});
        process.on("message", async ({ id, name, args }) => {
            try { process.send({ id, result: await calls[name](...args) ?? null }); } catch (error) { process.send({ id, error: String(error) }); }
        });
        process.send({ ready: true });
    });
    process.on("disconnect", () => app.exit());
`;

mkdirSync(DIR, { recursive: true });
await buildOverlay(esbuild, join(REPO, "phoenix/overlay"), DIR);
await esbuild.build({ stdin: { contents: APP, resolveDir: REPO, loader: "js" }, outfile: join(DIR, "app.mjs"), bundle: true, platform: "node", format: "esm", target: "node24", external: ["electron"] });

const engine = await startEngine({ dir: join(TESTENV, "engine-certificates"), plugins: [], read: () => ({}), notify() { }, log() { } });
const readPreferences = () => existsSync(PREFERENCES) ? JSON.parse(readFileSync(PREFERENCES, "utf8")) : {};
const { "desktop.window_state": windowState } = readPreferences();
const before = snapshotSystemState();
backupShortcuts();
const client = new DiscordPhoenixAdapter();
const end = Date.now() + LIMIT_MS;

const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
const app = spawn(createRequire(join(REPO, "ecosystem/desktop/package.json"))("electron"), [join(DIR, "app.mjs")], { stdio: ["ignore", "ignore", "inherit", "ipc"], env });
const waiting = new Map<number, PromiseWithResolvers<any>>();
const places: any[] = [];
let ended: number | null | undefined;
const ready = new Promise<void>(resolve => app.on("message", (message: any) => {
    if (message.ready) resolve();
    if (message.place) places.push(JSON.parse(message.place));
    if ("ended" in message) ended = message.ended;
    const call = waiting.get(message.id);
    if (message.error) call?.reject(new Error(message.error));
    else call?.resolve(message.result);
}));
let count = 0;
function ask(name: string, ...args: unknown[]): Promise<any> {
    const call = Promise.withResolvers<any>();
    waiting.set(++count, call);
    app.send({ id: count, name, args });
    return call.promise;
}

let tool: ReturnType<typeof spawn> | undefined;
let changes: ReturnType<typeof diffSystemState> = [];
const report: Record<string, unknown> = {};
try {
    await client.launch({ through: LAUNCHER, env: { N3KCORD_PROXY: engine.proxy, N3KCORD_AUTHORITY: engine.certificate } });
    await ready;
    const { pid } = client as unknown as { pid: number; };
    await ask("follow", String(pid));
    await ask("show", "First", { id: "a", place: "top-left", text: "N3kCord overlay" });
    await ask("show", "First", { id: "b", place: "bottom-left", text: "Left of the message box" });
    await ask("show", "Second", { id: "a", place: "top-left", text: "Another plugin, with a text that is long enough to need a second line here" });
    await ask("show", "Second", { id: "b", place: "top-right", text: "<b>not bold</b>" });
    await ask("show", "Third", { id: "a", place: "top-left", text: "أهلا بيك" });
    await ask("show", "Third", { id: "b", place: "top", text: "In the middle" });
    await ask("show", "oneko", { id: "cat", place: "window", animate: "oneko" });

    // The first window is the updater's
    while (!places.some(place => place.visible && place.width > 700)) {
        if (Date.now() > end - 15_000 || !client.running) throw new Error("Phoenix did not open its window");
        await sleep(100);
    }

    tool = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(REPO, "phoenix/overlay/e2e.ps1"), "-ProcessId", String(pid)], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, CAPTURES: DIR } });
    const answers = createInterface({ input: tool.stdout! })[Symbol.asyncIterator]();
    const run = async (command: string): Promise<State> => {
        tool!.stdin!.write(`${command}\n`);
        const { value, done } = await answers.next();
        assert.ok(!done, `${command} was not answered`);
        return JSON.parse(value);
    };
    /** Exactly over Phoenix, in front of it, and in front of nothing else. */
    async function check(name: string) {
        const state = await run("wait 300");
        report[name] = state;
        assert.deepEqual(state.overlay, state.phoenix, `${name}: not where Phoenix is`);
        assert.ok(state.isVisible, `${name}: not visible`);
        assert.equal(state.overlayDepth, state.phoenixDepth - 1, `${name}: not directly in front of Phoenix`);
        assert.ok(!state.isTopmost && !state.hasFocus, `${name}: floats or has the focus`);
        return state;
    }

    const { displays, pointer } = await run(`use ${await ask("window")}`);
    report.displays = displays;
    await run("place 200 60 1000 660");
    await run("front");
    let { phoenix: [x, y, width, height], style, isClickedThrough } = await check("start");
    // WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW and WS_EX_TRANSPARENT
    for (const flag of [0x08000000, 0x80, 0x20]) assert.ok(style & flag, `the overlay has no style ${flag.toString(16)}`);
    assert.ok(isClickedThrough, "the overlay takes clicks");

    // What is really on the screen, beside the text in the first item
    const colorAt = async ([left, top]: number[]) => (await run(`color ${left + 12 + 4} ${top + 88 + 16}`)).color;
    assert.equal(await colorAt([x, y]), BACKGROUND, "nothing is drawn");

    const page = await ask("page");
    report.page = page;
    assert.equal(page.visibility, "visible");
    const texts = page.boxes.filter((box: any) => box.text);
    assert.equal(texts.length, 6);
    assert.ok(texts.some((box: any) => box.text === "<b>not bold</b>"), "a text was read as HTML");
    for (const [i, { box: a }] of texts.entries()) for (const { box: b } of texts.slice(i + 1)) assert.ok(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1], "two items cover each other");
    // Whoever uses this computer may move the mouse in between, and then the cat goes after that
    const place = [x + 330, y + 420];
    for (let i = 0; ; i++) {
        await run(`pointer ${place[0]} ${place[1]}`);
        if (isDeepStrictEqual((await run("wait 5000")).pointer, place)) break;
        if (i === 2) throw new Error("Someone is using the mouse, so this cannot be tested now");
    }
    // Phoenix's window has other pixels than the page when its display is scaled
    const { scale } = page;
    const target = place.map((at, i) => (at - [x, y][i]) / scale);
    await ask("show", "Mouse", { id: "a", place: "mouse", text: "At the pointer" });
    await sleep(200);
    const { boxes } = await ask("page"), cat = boxes.find((box: any) => box.pose), atPointer = boxes.find((box: any) => box.text === "At the pointer");
    await ask("hide", "Mouse", "a");
    report.cat = cat;
    await ask("picture", join(DIR, "page.png"));
    report.captured = (await run(`capture ${x + 8} ${y + 8} ${Math.floor(width / 2)} ${height - 16} 1`)).isOwn;
    await run(`pointer ${pointer[0]} ${pointer[1]}`);
    assert.ok(Math.hypot(cat.box[0] + 16 - target[0], cat.box[1] + 16 - target[1]) < 50, "the cat did not come to the pointer");
    assert.ok(Math.hypot(atPointer.box[0] - target[0], atPointer.box[1] - target[1]) < 25, "the text is not at the pointer");

    report.move = (await run("glide 6 3 0 0 40")).lags;
    await check("moved");
    report.resize = (await run("glide 0 0 5 3 30")).lags;
    ({ phoenix: [x, y, width, height] } = await check("resized"));
    const { size }: { size: number[]; } = await ask("page");
    assert.ok(Math.abs(size[0] * scale - width) <= 1 && Math.abs(size[1] * scale - height) <= 1, "the page has another size than the window");

    await run("show 6");
    const minimised = report.minimised = await run("wait 500");
    assert.ok(minimised.isMinimised && !minimised.isVisible, "visible while Phoenix is minimised");
    assert.equal(places.at(-1).visible, false);
    await run("show 9");
    await run("wait 300");
    await run("front");
    await check("restored");
    assert.equal(await colorAt([x, y]), BACKGROUND, "nothing is drawn after Phoenix was minimised");

    await run(`cover ${x + 10} ${y + 60} 240 90`);
    const covered = await check("covered");
    assert.ok(covered.coverDepth < covered.overlayDepth, "in front of another program's window");
    report.coveredCaptured = (await run(`capture ${x + 8} ${y + 8} ${Math.floor(width / 2)} ${height - 16} 2`)).isOwn;
    assert.equal(await colorAt([x, y]), "008080", "drawn over another program's window");
    await run("uncover");
    await run("back");
    await check("behind the others");
    await run("front");
    await check("in front again");
    await run("show 3");
    await check("maximised");
    await run("show 9");
    await check("back to its size");

    // A display with another scaling, if there is one. Phoenix changes its size by itself there, and so does the overlay
    const { dpi } = await run("state"), other = displays!.find(display => display[4] !== dpi);
    if (other) {
        await run(`place ${other[0] + 100} ${other[1] + 100} 1000 660`);
        assert.equal((await check("other display")).dpi, other[4]);
        const { size, scale } = report.otherPage = await ask("page");
        assert.equal(scale, other[4] / 96);
        const { phoenix } = report["other display"] as State;
        assert.ok(Math.abs(size[0] * scale - phoenix[2]) <= 2 && Math.abs(size[1] * scale - phoenix[3]) <= 2, "the page has another size than the window");
        report.otherMove = (await run("glide 6 3 0 0 20")).lags;
        await check("moved there");
        report.otherCaptured = (await run(`capture ${phoenix[0] + 144} ${phoenix[1] + 84} ${Math.floor(phoenix[2] / 2)} 1200 3`)).isOwn;
        await run("place 200 60 1000 660");
        await check("first display again");
    }

    await ask("clear", "First");
    for (const plugin of ["Second", "Third", "oneko"]) await ask("clear", plugin);
    assert.ok(!(await run("wait 300")).isVisible, "visible with nothing to show");
} finally {
    tool?.stdin!.end();
    await client.close();
    writeFileSync(PREFERENCES, JSON.stringify({ ...readPreferences(), "desktop.window_state": windowState }, null, 2));
    engine.close();
    await sleep(1200);
    restoreShortcuts();
    changes = diffSystemState(before, snapshotSystemState());
    console.log(JSON.stringify({ version: client.version, ...report, printed: places.length, ended, changes }, null, 1).replace(/\n\s+(?=[-\d\]])/g, " "));
}
const isClosed = app.connected && await ask("window") === null;
// Its processes can need minutes to end, which nothing here has to wait for
app.disconnect();
app.unref();
assert.equal(ended, 0, "the launcher did not end with Phoenix");
assert.ok(isClosed, "the overlay did not close with Phoenix");
assert.deepEqual(changes, []);
console.log("The overlay stays on Phoenix");
process.exit();
