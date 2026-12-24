/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import { startEngine } from "../../phoenix/engine/index.ts";
import type { PhoenixPlugin, Setting } from "../../phoenix/engine/types.ts";
import { plugins as included } from "../../phoenix/plugins/index.ts";
import { DISCORD_ROOT, HOME, PHOENIX_PROGRAMS, SOURCE } from "./paths.ts";

const DIR = join(HOME, "phoenix"), SETTINGS = join(DIR, "settings.json"), CUSTOM = join(DIR, "plugins"), BUILT = join(DIR, "built");
type Stored = Record<string, { enabled?: boolean; } & Record<string, unknown>>;

let engine: Awaited<ReturnType<typeof startEngine>> | null = null;
let client: number | null = null;
let custom: { file: string; plugin: PhoenixPlugin; }[] = [];

const read = (): Stored => existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, "utf8")) : {};
// MessageLogger stays last, because it keeps messages the way the others made them
const all = () => [...included.filter(p => p.name !== "MessageLogger"), ...custom.map(c => c.plugin), ...included.filter(p => p.name === "MessageLogger")];

export function phoenixVersion() {
    if (!existsSync(DISCORD_ROOT)) return null;
    return readdirSync(DISCORD_ROOT).filter(d => d.startsWith("phoenix-") && existsSync(join(DISCORD_ROOT, d, "Discord.exe")))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1)?.slice(8) ?? null;
}

export function phoenixState() {
    const stored = read();
    return {
        version: phoenixVersion(), running: isPhoenixRunning(),
        plugins: all().map(p => ({
            name: p.name, description: p.description, vencord: p.vencord ?? null, enabled: !!stored[p.name]?.enabled,
            file: custom.find(c => c.plugin === p)?.file ?? null,
            settings: Object.entries<Setting>(p.settings ?? {}).map(([key, setting]) => ({ key, ...setting, value: stored[p.name]?.[key] ?? setting.default }))
        })).sort((a, b) => a.name.localeCompare(b.name, "en"))
    };
}

function check(setting: Setting, value: unknown) {
    if (typeof value !== typeof setting.default) return false;
    if (setting.type === "select") return setting.options.some(o => o.value === value);
    if (setting.type === "number") return Number.isFinite(value) && (value as number) >= (setting.min ?? -Infinity) && (value as number) <= (setting.max ?? Infinity);
    return true;
}

/** Changes one setting, or `enabled`. A running Phoenix follows at once. */
export function setPhoenix(name: string, key: string, value: unknown) {
    const plugin = all().find(p => p.name === name), setting = plugin?.settings?.[key];
    if (!plugin || !(key === "enabled" ? typeof value === "boolean" : setting && check(setting, value))) throw new Error("Unknown setting or value");
    const stored = read();
    stored[name] = { ...stored[name], [key]: value };
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${SETTINGS}.new`, JSON.stringify(stored, null, 4));
    renameSync(`${SETTINGS}.new`, SETTINGS);
    engine?.reload();
}

/** Turns on every Phoenix plugin whose Vencord original is on. */
export function copyFromVencord(enabled: Record<string, boolean>) {
    const names = included.filter(p => p.vencord && enabled[p.vencord]).map(p => p.name);
    for (const name of names) setPhoenix(name, "enabled", true);
    return names;
}

function isPhoenixRunning() {
    if (!client) return false;
    try {
        return process.kill(client, 0);
    } catch {
        client = null;
        return false;
    }
}

function requireClosed() {
    const pattern = join(DISCORD_ROOT, "phoenix-*").replaceAll("'", "''");
    const running = execFileSync("powershell", ["-NoProfile", "-Command", `@(Get-Process Discord -ErrorAction Ignore | Where-Object Path -like '${pattern}').Count`], { encoding: "utf8" });
    if (Number(running.trim())) throw new Error("Quit Discord Phoenix first. It has to be started from here to have plugins.");
}

/** Starts Phoenix with its traffic going through this app, so the app has to keep running until Phoenix is closed. */
export async function openPhoenix(notify: (title: string, body: string) => void, log: (text: string) => void) {
    const version = phoenixVersion();
    if (!version) throw new Error("Discord Phoenix is not installed");
    requireClosed();
    // A new one each time, so that plugins added since then are there
    closeEngine();
    engine = await startEngine({ dir: join(DIR, "certificates"), plugins: all(), read, notify, log });
    const launcher = spawn(join(PHOENIX_PROGRAMS, "n3kcord-phoenix.exe"), [join(DISCORD_ROOT, `phoenix-${version}`, "Discord.exe")], {
        windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, N3KCORD_PROXY: engine.proxy, N3KCORD_AUTHORITY: engine.certificate }
    });
    let output = "", error = "";
    launcher.stdout.on("data", d => { output += d; });
    launcher.stderr.on("data", d => { error += d; });
    // Not "close": Phoenix can inherit the pipes and would hold them open until it ends
    const [code] = await once(launcher, "exit");
    if (code === 0 && !output) await once(launcher.stdout, "data");
    launcher.stdout.destroy();
    launcher.stderr.destroy();
    if (code !== 0) throw new Error(error.trim() || "Phoenix could not be started");
    client = Number(output);
}

export function closeEngine() {
    engine?.close();
    engine = null;
}

const isPhoenixPlugin = (file: string) => /\.ts$/.test(file) && !/\.(test|d)\.ts$/.test(file) && statSync(file).isFile() && /definePhoenixPlugin\(/.test(readFileSync(file, "utf8"));

/** Compiles one plugin file. The interface always comes from this app, so a plugin only needs its own file. */
async function compile(file: string) {
    const esbuild: typeof import("esbuild") = createRequire(join(SOURCE, "package.json"))("esbuild");
    const outfile = join(BUILT, `${basename(file, ".ts")}.${statSync(file).mtimeMs.toString(36)}.mjs`);
    await esbuild.build({
        entryPoints: [file], outfile, bundle: true, platform: "node", format: "esm", target: "node24", logLevel: "silent",
        plugins: [{ name: "interface", setup(build) { build.onResolve({ filter: /(^|\/)engine\/types(\.ts)?$|^@n3kcord\/phoenix$/ }, () => ({ path: join(SOURCE, "phoenix/engine/types.ts") })); } }]
    });
    const plugin: PhoenixPlugin = (await import(pathToFileURL(outfile).href)).default;
    if (!plugin?.name) throw new Error(`${basename(file)} does not export a plugin`);
    if (included.some(p => p.name === plugin.name)) throw new Error(`${plugin.name} is already included`);
    return plugin;
}

/** Loads the person's own Phoenix plugins. One that does not load is skipped and reported. */
export async function loadCustomPhoenix(log: (text: string) => void) {
    custom = [];
    for (const file of existsSync(CUSTOM) ? readdirSync(CUSTOM) : []) {
        try {
            custom.push({ file, plugin: await compile(join(CUSTOM, file)) });
        } catch (e) {
            log(`Phoenix plugin ${file} did not load: ${(e as Error).message.split("\n")[0]}`);
        }
    }
}

export const findPhoenixPlugins = (source: string) => statSync(source).isDirectory() ? readdirSync(source).map(f => join(source, f)).filter(isPhoenixPlugin) : [source].filter(isPhoenixPlugin);

/** Adds plugins after compiling all of them, so a broken one changes nothing. They load the next time Phoenix is opened. */
export async function addPhoenixPlugins(files: string[], log: (text: string) => void) {
    const names: string[] = [];
    for (const file of files) names.push((await compile(file)).name);
    mkdirSync(CUSTOM, { recursive: true });
    for (const file of files) copyFileSync(file, join(CUSTOM, basename(file)));
    await loadCustomPhoenix(log);
    return names;
}

export async function removePhoenixPlugin(file: string, log: (text: string) => void) {
    if (!custom.some(c => c.file === file)) throw new Error("Unknown plugin");
    unlinkSync(join(CUSTOM, file));
    await loadCustomPhoenix(log);
}
