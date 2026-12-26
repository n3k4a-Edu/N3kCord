/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { createInterface, type Interface } from "node:readline";
import { pathToFileURL } from "node:url";

import type { BuildOptions } from "esbuild";

import type { OverlayHost } from "../../phoenix/engine/hub.ts";
import { startEngine } from "../../phoenix/engine/index.ts";
import type { PhoenixPlugin, Setting } from "../../phoenix/engine/types.ts";
import { groups } from "../../phoenix/plugins/groups.ts";
import { plugins as included } from "../../phoenix/plugins/index.ts";
import { DISCORD_ROOT, HOME, PHOENIX_PROGRAMS, PRODUCT_FILE, SOURCE } from "./paths.ts";

const DIR = join(HOME, "phoenix"), SETTINGS = join(DIR, "settings.json"), CUSTOM = join(DIR, "plugins"), BUILT = join(DIR, "built");
type Stored = Record<string, { enabled?: boolean; } & Record<string, unknown>>;

let engine: Awaited<ReturnType<typeof startEngine>> | null = null;
let client: number | null = null;
let overlay: (OverlayHost & { follow(launcher: ChildProcess, lines: Interface): void; }) | undefined;
let custom: { file: string; plugin: PhoenixPlugin; }[] = [];

/** Lets plugins draw over Phoenix. Only the desktop app can, as this needs a window. */
export function useOverlay(host: typeof overlay) {
    overlay = host;
}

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
        version: phoenixVersion(), running: isPhoenixRunning(), groups: Object.keys(groups),
        plugins: all().map(p => ({
            name: p.name, description: p.description, automatic: p.automatic ?? null, vencord: p.vencord ?? null, enabled: !!stored[p.name]?.enabled,
            // Null for the person's own
            group: Object.keys(groups).find(group => groups[group].includes(p.name)) ?? null,
            commands: p.commands?.map(({ name, options = "" }) => `.${name} ${options}`.trim()) ?? [],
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

function save(stored: Stored) {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${SETTINGS}.new`, JSON.stringify(stored, null, 4));
    renameSync(`${SETTINGS}.new`, SETTINGS);
    engine?.reload();
}

/** Changes one setting, or `enabled`. A running Phoenix follows at once. */
export function setPhoenix(name: string, key: string, value: unknown) {
    const plugin = all().find(p => p.name === name), setting = plugin?.settings?.[key];
    if (!plugin || !(key === "enabled" ? typeof value === "boolean" : setting && check(setting, value))) throw new Error("Unknown setting or value");
    const stored = read();
    const wasEnabled = stored[name]?.enabled;
    stored[name] = { ...stored[name], [key]: value };
    save(stored);
    // The engine does it while Phoenix is open
    if (key === "enabled" && wasEnabled && !value && !engine) void Promise.resolve(plugin.forget?.()).catch(() => { });
}

/** Turns on the Phoenix plugins that are off and whose Vencord originals are on. Those that act on their own are only named, in `left`. */
export function copyFromVencord(enabled: Record<string, boolean>) {
    const stored = read(), off = included.filter(p => p.vencord && enabled[p.vencord] && !stored[p.name]?.enabled);
    const names = off.filter(p => !p.automatic).map(p => p.name);
    for (const name of names) stored[name] = { ...stored[name], enabled: true };
    if (names.length) save(stored);
    return { names, left: off.filter(p => p.automatic).map(p => p.name) };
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
    const { version: n3kcord, vencordVersion: vencord } = JSON.parse(readFileSync(PRODUCT_FILE, "utf8"));
    const own = engine = await startEngine({
        dir: join(DIR, "certificates"), data: join(DIR, "data"), plugins: all(), read, notify, log, overlay, client: () => client,
        about: { n3kcord, vencord, phoenix: version }, setEnabled: (name, enabled) => setPhoenix(name, "enabled", enabled)
    });
    const launcher = spawn(join(PHOENIX_PROGRAMS, "n3kcord-phoenix.exe"), [...overlay ? ["--follow"] : [], join(DISCORD_ROOT, `phoenix-${version}`, "Discord.exe")], {
        windowsHide: true, stdio: [overlay ? "pipe" : "ignore", "pipe", "pipe"], env: { ...process.env, N3KCORD_PROXY: engine.proxy, N3KCORD_AUTHORITY: engine.certificate }
    });
    let error = "";
    launcher.stderr!.on("data", d => { error += d; });
    const lines = createInterface({ input: launcher.stdout! });
    const started = Promise.withResolvers<string>();
    lines.once("line", pid => {
        overlay?.follow(launcher, lines);
        started.resolve(pid);
    });
    // Not "close": without an overlay Phoenix can inherit the pipes and would hold them open until it ends
    launcher.once("error", started.reject);
    launcher.once("exit", code => {
        if (code) started.reject(new Error(error.trim() || "Phoenix could not be started"));
        // With an overlay the launcher ends with Phoenix, and then plugins have nothing left to do
        if (overlay && engine === own && !isPhoenixRunning()) closeEngine();
    });
    client = Number(await started.promise);
    if (overlay) return;
    launcher.stdout!.destroy();
    launcher.stderr!.destroy();
}

export function closeEngine() {
    engine?.close();
    engine = null;
}

const isPhoenixPlugin = (file: string) => /\.ts$/.test(file) && !/\.(test|d)\.ts$/.test(file) && statSync(file).isFile() && /definePhoenixPlugin\(/.test(readFileSync(file, "utf8"));

const INTERFACE = /(^|\/)engine\/types(\.ts)?$|^@n3kcord\/phoenix$/, CONSTANTS = "@main/utils/constants";

/**
 * What both steps of a build share. A plugin can use the `native.ts` of a Vencord plugin, so this has what Vencord's
 * build gives to one: `electron`, DATA_DIR and files in base64. DATA_DIR is not Vencord's, as Discord Classic may use that now.
 */
const bundle = (options: BuildOptions, isFinal: boolean): BuildOptions => ({
    ...options, bundle: true, platform: "node", format: "esm", target: "node24", logLevel: "silent", charset: "utf8", external: ["electron"],
    define: { IS_DEV: "false", ...isFinal && { __dirname: "import.meta.dirname" } },
    plugins: [{
        name: "n3kcord",
        setup(build) {
            build.onResolve({ filter: INTERFACE }, () => isFinal ? { path: join(SOURCE, "phoenix/engine/types.ts") } : { path: "@n3kcord/phoenix", external: true });
            build.onResolve({ filter: /^@main\/utils\/constants$/ }, () => isFinal ? { path: CONSTANTS, namespace: "constants" } : { path: CONSTANTS, external: true });
            build.onLoad({ filter: /./, namespace: "constants" }, () => ({ contents: `export const DATA_DIR = ${JSON.stringify(join(DIR, "files"))};` }));
            build.onResolve({ filter: /^file:\/\/.+\?base64$/ }, ({ path, resolveDir }) => ({ path: join(resolveDir, path.slice("file://".length, -"?base64".length)), namespace: "base64" }));
            build.onLoad({ filter: /./, namespace: "base64" }, ({ path }) => ({ contents: readFileSync(path), loader: "base64" }));
        }
    }]
});
const loadEsbuild = (): typeof import("esbuild") => createRequire(join(SOURCE, "package.json"))("esbuild");

/** Compiles one plugin file. The interface always comes from this app. */
async function compile(file: string) {
    const { outputFiles } = await loadEsbuild().build({ ...bundle({ entryPoints: [file] }, true), write: false }), code = outputFiles![0].contents;
    // Node keeps what it loaded by its address, so other code needs another one
    const outfile = join(BUILT, `${createHash("sha256").update(code).digest("hex").slice(0, 24)}.mjs`);
    mkdirSync(BUILT, { recursive: true });
    writeFileSync(outfile, code);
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
            const plugin = await compile(join(CUSTOM, file));
            if (custom.some(other => other.plugin.name === plugin.name)) throw new Error(`There is another file with ${plugin.name}`);
            custom.push({ file, plugin });
        } catch (e) {
            log(`Phoenix plugin ${file} did not load: ${(e as Error).message.split("\n")[0]}`);
        }
    }
}

/** A plugin for both kinds of Discord has its version for Phoenix here. */
const INSIDE = "phoenix/index.ts";

/** The plugins in a chosen file or folder, in the `phoenix` folder of a Vencord plugin, and in those of a folder of Vencord plugins. */
export function findPhoenixPlugins(source: string) {
    if (!statSync(source).isDirectory()) return [source].filter(isPhoenixPlugin);
    const inside = readdirSync(source).filter(f => f !== "node_modules" && !f.startsWith(".")).map(f => join(source, f));
    return [...inside, ...[source, ...inside].map(folder => join(folder, INSIDE)).filter(existsSync)].filter(isPhoenixPlugin);
}

/** Puts a plugin of several files into one, which is all that is kept of it. Null when it is only one already. */
async function pack(file: string) {
    const { outputFiles, metafile } = await loadEsbuild().build({ ...bundle({ entryPoints: [file] }, false), write: false, metafile: true });
    return Object.keys(metafile!.inputs).length > 1 ? outputFiles![0].text : null;
}

/**
 * Compiles plugins and returns a function that adds them, so that a broken one changes nothing. They load the next time
 * Phoenix is opened. One with the name of a plugin that is there already replaces it.
 */
export async function preparePhoenixPlugins(files: string[]) {
    const plugins: { name: string; file: string; text: string; }[] = [];
    for (const file of files) {
        const { name } = await compile(file);
        if (plugins.some(other => other.name === name)) throw new Error(`Two of these plugins are called ${name}`);
        plugins.push({ name, file, text: await pack(file) ?? readFileSync(file, "utf8") });
    }
    return async (log: (text: string) => void) => {
        mkdirSync(CUSTOM, { recursive: true });
        const replaced = custom.filter(({ plugin }) => plugins.some(({ name }) => name === plugin.name)).map(({ file }) => file);
        for (const file of replaced) unlinkSync(join(CUSTOM, file));
        const taken = new Set(custom.map(({ file }) => file).filter(file => !replaced.includes(file)).map(file => file.toLowerCase()));
        for (const { name, file, text } of plugins) {
            // The version for Phoenix of a Vencord plugin is always called index.ts
            const wanted = basename(file) === "index.ts" ? name.replace(/[^\p{L}\p{N}_-]/gu, "_") : basename(file, ".ts");
            let free = `${wanted}.ts`;
            for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${wanted}-${i}.ts`;
            taken.add(free.toLowerCase());
            writeFileSync(join(CUSTOM, free), text);
        }
        await loadCustomPhoenix(log);
        return plugins.map(({ name }) => name);
    };
}

export async function removePhoenixPlugin(file: string, log: (text: string) => void) {
    const plugin = custom.find(c => c.file === file)?.plugin;
    if (!plugin) throw new Error("Unknown plugin");
    if (engine && read()[plugin.name]?.enabled) throw new Error("Turn the plugin off first, or close Phoenix");
    await plugin.forget?.();
    unlinkSync(join(CUSTOM, file));
    await loadCustomPhoenix(log);
}
