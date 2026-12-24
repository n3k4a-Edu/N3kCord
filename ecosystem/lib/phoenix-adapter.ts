/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { TESTENV, WINDOW_SCRIPT } from "./paths.ts";

const PROFILE = join(TESTENV, "phoenix-profile");
// Phoenix refuses to migrate the user's data while this folder also holds files, so none may be left behind.
const DEFAULT_DATA = [process.env.LOCALAPPDATA, process.env.APPDATA].map(root => join(root ?? "", "DiscordPhoenix"));

/**
 * Drives the native Phoenix client from outside. It has no DOM or debugging protocol,
 * so only window capture and Windows UI Automation are available.
 */
export class DiscordPhoenixAdapter {
    readonly client = "phoenix";
    version = "";
    private proc?: ChildProcess;
    private pid?: number;
    private strayFolders: string[] = [];

    /** `through` is a launcher that starts the client itself and prints its process id. */
    async launch({ through, env = {} }: { through?: string; env?: Record<string, string>; } = {}) {
        const install = join(process.env.LOCALAPPDATA!, "Discord");
        const dir = readdirSync(install).filter(d => d.startsWith("phoenix-"))
            .sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
        if (!dir) throw new Error("Discord Phoenix is not installed");
        this.version = dir.slice("phoenix-".length);
        const copy = join(TESTENV, "Phoenix", dir);
        if (!existsSync(copy)) cpSync(join(install, dir), copy, { recursive: true });
        const data = join(PROFILE, "local"), roaming = join(PROFILE, "roaming"), electron = join(PROFILE, "electron");
        for (const d of [data, roaming, electron]) mkdirSync(d, { recursive: true });
        this.strayFolders = DEFAULT_DATA.filter(d => !existsSync(d));
        const program = join(copy, "Discord.exe");
        this.proc = spawn(through ?? program, [...through ? [program] : [], "--multi-instance"], {
            stdio: ["ignore", through ? "pipe" : "ignore", "ignore"],
            env: {
                ...process.env,
                DISCORD_DATA_DIR: data, LIBDISCORD_DATA_DIR: data, DISCORD_DESKTOP_LOG_DIR: join(data, "logs"), DISCORD_CLIPS_DIR: join(data, "clips"),
                DISCORD_ROAMING_DIR: roaming, LIBDISCORD_ROAMING_DIR: roaming,
                LOCALAPPDATA: data, APPDATA: roaming,
                // Phoenix can import the session of the Electron client found here, so it must not see the user's.
                DISCORD_USER_DATA_DIR: electron,
                ...env
            }
        });
        this.pid = this.proc.pid;
        if (through) {
            const [printed] = await Promise.race([once(this.proc.stdout!, "data"), once(this.proc, "exit").then(() => { throw new Error("The launcher did not start Phoenix"); })]);
            this.pid = Number(printed);
        }
    }

    get running() {
        try { return !!this.pid && process.kill(this.pid, 0); } catch { return false; }
    }

    /** Screenshot plus accessible UI elements. `window` is false until the client has drawn one. */
    observe(screenshot: string, width = 0): { window: boolean; title?: string; elementCount?: number; elements?: { type: string; name: string; }[]; } {
        if (!this.pid) throw new Error("Discord Phoenix is not running");
        return JSON.parse(execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", WINDOW_SCRIPT,
            "-ProcessId", String(this.pid), "-Screenshot", screenshot, "-Width", String(width)], { encoding: "utf8", timeout: 30_000 }));
    }

    async close() {
        if (this.pid && this.running) {
            spawnSync("taskkill", ["/pid", String(this.pid), "/T", "/F"], { stdio: "ignore" });
            for (let i = 0; i < 40 && this.running; i++) await sleep(250);
            await sleep(500);
        }
        this.pid = undefined;
        for (const folder of this.strayFolders) rmSync(folder, { recursive: true, force: true });
        this.strayFolders = [];
    }
}
