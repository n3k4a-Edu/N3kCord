/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildAsar } from "./asar.ts";

export interface Manifest { version: string; vencordRevision: string; builtAt: string; files: Record<string, string>; }
export interface Bundle { manifest: Manifest; files: Record<string, string>; }
interface State { active: string | null; previous: string | null; }

export type Injection = { kind: "none"; } | { kind: "ours"; } | { kind: "other"; path: string; };

const FILES = ["patcher.js", "preload.js", "renderer.js", "renderer.css"];
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const byVersion = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

function writeAtomic(file: string, data: string | Buffer) {
    writeFileSync(`${file}.new`, data);
    renameSync(`${file}.new`, file);
}

/** Reads a build folder into one verifiable object. */
export function createBundle(dir: string, info: Omit<Manifest, "files">): Bundle {
    const files: Record<string, string> = {}, hashes: Record<string, string> = {};
    for (const name of readdirSync(dir).filter(f => FILES.some(n => f === n || f === `${n}.LEGAL.txt`))) {
        const data = readFileSync(join(dir, name));
        files[name] = data.toString("base64");
        hashes[name] = sha256(data);
    }
    for (const name of FILES) if (!files[name]) throw new Error(`The build is missing ${name}`);
    return { manifest: { ...info, files: hashes }, files };
}

/** Manages installed builds and the injection into Discord Classic. `isRunning` guards files Discord holds open. */
export function createDistribution({ home, discordRoot, isRunning }: { home: string; discordRoot: string; isRunning(): boolean; }) {
    const versionsDir = join(home, "versions"), loader = join(home, "loader.js"), stateFile = join(home, "state.json"), replaced = join(home, "replaced");

    const readState = (): State => existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { active: null, previous: null };
    const appDirs = () => existsSync(discordRoot) ? readdirSync(discordRoot).filter(d => /^app-\d/.test(d) && existsSync(join(discordRoot, d, "resources"))).sort(byVersion) : [];
    const resources = (app: string) => join(discordRoot, app, "resources");

    function injection(app: string): Injection {
        const asar = join(resources(app), "app.asar");
        // Without _app.asar the client is unmodified. An injector is a tiny archive that requires one file.
        if (!existsSync(join(resources(app), "_app.asar")) || !existsSync(asar)) return { kind: "none" };
        const target = /require\((".*?")\)/.exec(readFileSync(asar, "latin1"))?.[1];
        const path = target ? JSON.parse(target) : "unknown";
        return path === loader ? { kind: "ours" } : { kind: "other", path };
    }

    function versions(): Manifest[] {
        if (!existsSync(versionsDir)) return [];
        return readdirSync(versionsDir).filter(v => existsSync(join(versionsDir, v, "manifest.json"))).sort(byVersion).reverse()
            .map(v => JSON.parse(readFileSync(join(versionsDir, v, "manifest.json"), "utf8")));
    }

    function verify(version: string) {
        const dir = join(versionsDir, version);
        const manifest: Manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
        for (const [name, hash] of Object.entries(manifest.files)) {
            if (!existsSync(join(dir, name)) || sha256(readFileSync(join(dir, name))) !== hash) throw new Error(`Version ${version} is damaged (${name})`);
        }
    }

    /** Stores a build without activating it. */
    function addBuild({ manifest, files }: Bundle) {
        if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(manifest.version)) throw new Error("Invalid version in build");
        for (const name of FILES) if (!files[name]) throw new Error(`The build is missing ${name}`);
        const dir = join(versionsDir, manifest.version), staging = `${dir}.partial`;
        rmSync(staging, { recursive: true, force: true });
        mkdirSync(staging, { recursive: true });
        for (const [name, content] of Object.entries(files)) {
            if (!/^[\w.]+$/.test(name)) throw new Error("Invalid file name in build");
            const data = Buffer.from(content, "base64");
            if (sha256(data) !== manifest.files[name]) throw new Error(`${name} does not match its checksum`);
            writeFileSync(join(staging, name), data);
        }
        writeFileSync(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2));
        rmSync(dir, { recursive: true, force: true });
        renameSync(staging, dir);
    }

    /** Selects the build Discord loads on its next start. Also used to go back to an older one. */
    function activate(version: string) {
        if (!versions().some(v => v.version === version)) throw new Error("Unknown version");
        verify(version);
        const { active, previous } = readState();
        writeAtomic(loader, `require("./versions/${version}/patcher.js");\n`);
        writeAtomic(stateFile, JSON.stringify({ active: version, previous: active === version ? previous : active }));
    }

    function requireClosed() {
        if (isRunning()) throw new Error("Quit Discord first, including its icon next to the clock");
    }

    function install() {
        requireClosed();
        const app = appDirs().at(-1);
        if (!app) throw new Error("Discord Classic is not installed");
        if (!readState().active) throw new Error("No build has been added yet");
        verify(readState().active!);
        const current = injection(app), dir = resources(app), asar = join(dir, "app.asar");
        if (current.kind === "ours") return;
        if (current.kind === "other") {
            // Kept so that uninstalling gives the user back the mod they had.
            mkdirSync(replaced, { recursive: true });
            writeFileSync(join(replaced, "app.asar"), readFileSync(asar));
        } else {
            rmSync(join(replaced, "app.asar"), { force: true });
            renameSync(asar, join(dir, "_app.asar"));
        }
        try {
            writeAtomic(asar, buildAsar({ "index.js": `require(${JSON.stringify(loader)})`, "package.json": JSON.stringify({ name: "discord", main: "index.js" }) }));
        } catch (e) {
            if (current.kind === "none") renameSync(join(dir, "_app.asar"), asar);
            throw e;
        }
    }

    function uninstall() {
        requireClosed();
        const saved = join(replaced, "app.asar");
        for (const app of appDirs().filter(a => injection(a).kind === "ours")) {
            const asar = join(resources(app), "app.asar");
            if (existsSync(saved)) writeAtomic(asar, readFileSync(saved));
            else renameSync(join(resources(app), "_app.asar"), asar);
        }
        rmSync(replaced, { recursive: true, force: true });
    }

    return {
        addBuild, activate, install, uninstall, versions,
        status() {
            const app = appDirs().at(-1);
            return { discordVersion: app?.slice(4) ?? null, injection: app ? injection(app) : { kind: "none" } as Injection, restoresOther: existsSync(join(replaced, "app.asar")), ...readState() };
        }
    };
}
