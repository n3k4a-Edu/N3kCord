/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { buildAsar } from "./asar.ts";
import { type Cdp, connect, listTargets } from "./cdp.ts";
import { INJECTOR, TEST_BUILD, TESTENV } from "./paths.ts";

const HOST_ROOT = join(TESTENV, "Discord");
const BASE_PORT = 9333;

/** Every worker owns a profile directory and debugging port, so parallel clients share nothing but the binary. */
export function workerPaths(worker: string) {
    const root = join(TESTENV, "workers", worker);
    return {
        discordData: join(root, "profile"),
        vencordData: join(root, "vencord"),
        settings: join(root, "vencord", "settings", "settings.json"),
        guardLog: join(root, "guard.log")
    };
}

export interface LogEntry { level: string; text: string; }

export function installedVersion(root = join(process.env.LOCALAPPDATA!, "Discord")) {
    const versions = readdirSync(root).filter(d => /^app-\d/.test(d))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    if (!versions.length) throw new Error(`No Discord Classic install in ${root}`);
    return versions.at(-1)!.slice(4);
}

/** Copies the installed client into .testenv and points the copy at this repo's build. The original is only read. */
export function prepareClassic({ force = false } = {}) {
    const version = installedVersion();
    const target = join(HOST_ROOT, `app-${version}`);
    if (force) rmSync(HOST_ROOT, { recursive: true, force: true });
    if (!existsSync(target)) {
        const source = join(process.env.LOCALAPPDATA!, "Discord", `app-${version}`);
        cpSync(source, target, { recursive: true });
        const resources = join(target, "resources");
        // An unmodified client has no _app.asar yet.
        if (!existsSync(join(resources, "_app.asar"))) cpSync(join(resources, "app.asar"), join(resources, "_app.asar"));
        rmSync(join(resources, "app.asar"));
        // The native updater rewrites the user's shortcuts to the running copy, so it must never start here.
        const modulesRoot = join(target, "local_modules");
        for (const dir of readdirSync(join(target, "modules"))) {
            const name = dir.replace(/-\d+$/, "");
            cpSync(join(target, "modules", dir, name), join(modulesRoot, name), { recursive: true });
        }
        const buildInfoPath = join(resources, "build_info.json");
        const buildInfo = JSON.parse(readFileSync(buildInfoPath, "utf8"));
        writeFileSync(buildInfoPath, JSON.stringify({ ...buildInfo, disableUpdater: true, localModulesRoot: modulesRoot }));
    }
    writeFileSync(join(target, "resources/app.asar"), buildAsar({
        "index.js": readFileSync(INJECTOR, "utf8"),
        "package.json": JSON.stringify({ name: "discord", main: "index.js" })
    }));
    return { version, exe: join(target, "Discord.exe") };
}

export class DiscordClassicAdapter {
    readonly client = "classic";
    readonly paths;
    private readonly port;
    version = "";
    logs: LogEntry[] = [];
    private proc?: ChildProcess;
    private cdp?: Cdp;

    constructor(worker = "main", portOffset = 0) {
        this.paths = workerPaths(worker);
        this.port = BASE_PORT + portOffset;
    }

    /** Only valid while the client is closed: a running client owns this file. */
    writeSettings(plugins: Record<string, Record<string, unknown>>) {
        mkdirSync(join(this.paths.vencordData, "settings"), { recursive: true });
        mkdirSync(this.paths.discordData, { recursive: true });
        writeFileSync(this.paths.settings, JSON.stringify({
            autoUpdate: false,
            autoUpdateNotification: false,
            notifyAboutUpdates: false,
            cloud: { authenticated: false, settingsSync: false },
            plugins
        }, null, 4));
    }

    readSettings() { return JSON.parse(readFileSync(this.paths.settings, "utf8")); }

    get page() {
        if (!this.cdp?.open) throw new Error("Discord Classic is not connected");
        return this.cdp;
    }

    async launch({ timeoutMs = 40_000 } = {}) {
        if (await listTargets(this.port).then(() => true, () => false)) throw new Error(`Port ${this.port} is already in use`);
        const { version, exe } = prepareClassic();
        this.version = version;
        this.logs = [];
        this.proc = spawn(exe, ["--multi-instance", `--remote-debugging-port=${this.port}`], {
            stdio: "ignore",
            env: {
                ...process.env,
                DISCORD_USER_DATA_DIR: this.paths.discordData,
                VENCORD_USER_DATA_DIR: this.paths.vencordData,
                TESTENV_GUARD_LOG: this.paths.guardLog,
                TESTENV_PATCHER: join(TEST_BUILD, "patcher.js")
            }
        });

        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            if (this.proc.exitCode !== null) throw new Error(`Discord exited with code ${this.proc.exitCode}`);
            const target = (await listTargets(this.port).catch(() => []))
                .find(t => t.type === "page" && /^https:\/\/(\w+\.)?discord\.com\//.test(t.url) && !/overlay|popout/.test(t.url));
            if (target) {
                this.cdp = await connect(target.webSocketDebuggerUrl);
                break;
            }
            await sleep(400);
        }
        if (!this.cdp) throw new Error("Discord window did not appear in time");

        this.cdp.on("Runtime.consoleAPICalled", p => this.logs.push({
            level: p.type,
            text: p.args.map((a: any) => a.value ?? a.description ?? a.type).join(" ").slice(0, 2000)
        }));
        this.cdp.on("Runtime.exceptionThrown", p => this.logs.push({
            level: "exception",
            text: String(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 2000)
        }));
        await this.cdp.send("Runtime.enable");
        await this.cdp.send("Page.enable");
    }

    async waitFor(expression: string, timeoutMs = 60_000) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            if (await this.page.evaluate(`!!(${expression})`).catch(() => false)) return true;
            await sleep(250);
        }
        return false;
    }

    evaluate<T = any>(expression: string, timeoutMs?: number) { return this.page.evaluate<T>(expression, timeoutMs); }

    async screenshot(file: string) {
        const { data } = await this.page.send("Page.captureScreenshot", { format: "png" });
        writeFileSync(file, Buffer.from(data, "base64"));
    }

    async close() {
        this.cdp?.close();
        this.cdp = undefined;
        const { proc } = this;
        this.proc = undefined;
        if (proc?.pid && proc.exitCode === null) {
            const exited = new Promise(r => proc.once("exit", r));
            // Only the process tree this adapter started.
            spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
            await Promise.race([exited, sleep(10_000)]);
            await sleep(800);
        }
    }
}
