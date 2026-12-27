/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Vencord is updated from its official repository, not from this fork's releases. The app downloads the official source,
// adds this fork's page and the person's own plugins as userplugins, and builds it on their computer.
import { execFile, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import { downloadedText } from "./arabic-source.ts";
import { readExtension } from "./browser-extension.ts";
import { CUSTOM_PLUGINS } from "./custom-plugins.ts";
import { type Bundle, createBundle } from "./distribution.ts";
import { ARABIC_PLUGINS, type Edition, versionFor } from "./editions.ts";
import { copyTree, discard, removeTree } from "./files.ts";
import { HOME, LICENSES, SOURCE } from "./paths.ts";
import { getJson } from "./releases.ts";

export const OFFICIAL = "Vencord/Vencord";
const DOWNLOADED = join(HOME, "vencord"), RECORD = join(DOWNLOADED, "revision.json");
const run = promisify(execFile);

export interface Revision { revision: string; date: string; }
export interface Included extends Revision { version: string; vencordVersion: string; }

/** Removes work folders of a run that was cut off. */
export async function discardLeftovers() {
    for (const name of existsSync(HOME) ? readdirSync(HOME) : []) if (/^(build|download)-\w{6}$/.test(name)) await discard(join(HOME, name));
}

/** The Vencord source to build from: the official one downloaded last, unless this app came with a newer one. */
export function currentSource(included: Included) {
    const downloaded: Revision | null = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, "utf8")) : null;
    if (!downloaded || downloaded.date <= included.date) return { dir: SOURCE, downloaded: false, vencordVersion: included.vencordVersion, revision: included.revision, date: included.date };
    const vencordVersion: string = JSON.parse(readFileSync(join(DOWNLOADED, "source/package.json"), "utf8")).version;
    return { dir: join(DOWNLOADED, "source"), downloaded: true, vencordVersion, ...downloaded };
}

/** What the official repository has that the current source does not. */
export async function checkOfficial(from: string) {
    const d = await getJson(`https://api.github.com/repos/${OFFICIAL}/compare/${from}...main`);
    const latest = d.commits.at(-1);
    return {
        count: d.total_commits as number, commits: d.commits.slice(-50).reverse().map((c: any) => c.commit.message.split("\n")[0]) as string[],
        latest: latest ? { revision: latest.sha, date: new Date(latest.commit.committer.date).toISOString() } as Revision : null
    };
}

/** Downloads the official source at one commit. `use` runs with it in place, and a failure there puts the previous source back. */
export async function downloadOfficial({ revision, date }: Revision, use: () => Promise<void>) {
    if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error("GitHub returned an invalid commit");
    const res = await fetch(`https://codeload.github.com/${OFFICIAL}/tar.gz/${revision}`, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`Downloading Vencord failed with ${res.status}`);
    mkdirSync(HOME, { recursive: true });
    const next = mkdtempSync(join(HOME, "download-")), previous = `${DOWNLOADED}.previous`;
    try {
        writeFileSync(join(next, "source.tar.gz"), Buffer.from(await res.arrayBuffer()));
        mkdirSync(join(next, "source"));
        // Windows 10 and later include this program
        await run(join(process.env.SystemRoot!, "System32/tar.exe"), ["-xzf", "../source.tar.gz", "--strip-components=1"], { cwd: join(next, "source"), windowsHide: true });
        unlinkSync(join(next, "source.tar.gz"));
        writeFileSync(join(next, "revision.json"), JSON.stringify({ revision, date }));
        removeTree(previous);
        if (existsSync(DOWNLOADED)) renameSync(DOWNLOADED, previous);
        renameSync(next, DOWNLOADED);
        try {
            await use();
        } catch (e) {
            removeTree(DOWNLOADED);
            if (existsSync(previous)) renameSync(previous, DOWNLOADED);
            throw e;
        }
        removeTree(previous);
    } finally {
        await discard(next);
    }
}

/**
 * Links the packages this app brings instead of copying them, because antivirus programs check a copied esbuild.exe
 * again every time. Vencord's own types come from the source being built. `removeTree` only unlinks these.
 */
function linkPackages(work: string) {
    const from = join(SOURCE, "node_modules"), to = join(work, "node_modules"), types = join(work, "packages/discord-types");
    for (const name of readdirSync(from).flatMap(d => d.startsWith("@") ? readdirSync(join(from, d)).map(p => `${d}/${p}`) : [d])) {
        mkdirSync(join(to, name, ".."), { recursive: true });
        symlinkSync(name === "@vencord/discord-types" && existsSync(types) ? types : join(from, name), join(to, name), "junction");
    }
}

/**
 * Runs Vencord's build script. The result is what ecosystem/builder/exit.cjs prints, not the end of the process: on
 * some computers Windows takes minutes to end a finished Electron process.
 */
function runBuild(work: string, revision: string, script: string, flags: string[]) {
    return new Promise<{ code: number | null; errors: string; }>(resolve => {
        const args = ["--require=./ecosystem/builder/exit.cjs", "--require=./scripts/suppressExperimentalWarnings.js", script, "--standalone", ...flags];
        const child = spawn(process.execPath, args, {
            cwd: work, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
            env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", VENCORD_HASH: revision.slice(0, 9), VENCORD_REMOTE: OFFICIAL }
        });
        let output = "", errors = "";
        const done = (code: number | null) => {
            clearTimeout(timer);
            child.stdout.destroy();
            child.stderr.destroy();
            child.unref();
            resolve({ code, errors });
        };
        const timer = setTimeout(() => { child.kill(); done(null); }, 120_000);
        child.stderr.on("data", d => { errors += d; });
        child.stdout.on("data", d => {
            output += d;
            const result = /\nBUILD RESULT (\d+)\n/.exec(output);
            if (result) done(Number(result[1]));
        });
        child.on("error", e => { errors += e.message; done(null); });
        child.on("close", () => done(null));
    });
}

/** Runs one of Vencord's build scripts on its source with the edition's and the person's own plugins inside, and hands over the result. */
async function buildSource<T>(included: Included, edition: Edition, custom: string, script: string, flags: string[], use: (dist: string, version: string, source: ReturnType<typeof currentSource>) => T): Promise<T> {
    const source = currentSource(included), hasCustom = existsSync(custom);
    if (!existsSync(join(source.dir, "scripts/build/build.mjs"))) throw new Error("This copy of the app has no Vencord source to build from");
    mkdirSync(HOME, { recursive: true });
    const work = mkdtempSync(join(HOME, "build-"));
    try {
        for (const part of ["src", "scripts", "browser", "packages", "package.json", "tsconfig.json"]) {
            if (existsSync(join(source.dir, part))) copyTree(join(source.dir, part), join(work, part));
        }
        copyTree(join(SOURCE, "ecosystem"), join(work, "ecosystem"));
        linkPackages(work);
        const userplugins = join(work, "src/userplugins");
        removeTree(userplugins);
        const added = source.downloaded ? userplugins : join(work, "src/forkplugins");
        if (source.downloaded) copyTree(join(SOURCE, "src/forkplugins"), added);
        if (edition !== "arabic") for (const name of ARABIC_PLUGINS) removeTree(join(added, name));
        const text = edition === "arabic" ? downloadedText() : null;
        if (text) copyFileSync(text.file, join(added, "arabicUi/locales/discord/en-text/_all.json"));
        if (hasCustom) copyTree(custom, userplugins);
        const { code, errors } = await runBuild(work, source.revision, script, flags);
        if (code !== 0) {
            // Such as "src/userplugins/One/index.ts:1:7: ERROR: Could not resolve"
            const lines = [...new Set(errors.split(/\r?\n/).filter(l => /: ERROR: |Invalid plugin/.test(l)))].slice(0, 5);
            throw new Error(`Vencord could not be built, so nothing was changed.\n${lines.join("\n").replaceAll("src/userplugins/", "") || errors.slice(0, 500) || "The build did not finish"}`);
        }
        const version = `${source.vencordVersion}-${versionFor(included.version.split("-")[1], edition)}${text ? `.text${text.sha.slice(0, 7)}` : ""}${source.downloaded ? `.${source.revision.slice(0, 9)}` : ""}${hasCustom ? ".custom" : ""}`;
        return use(join(work, "dist"), version, source);
    } finally {
        void discard(work);
    }
}

/** Builds Vencord with the custom plugins inside. Its own updater is off, because it would replace this build with one that lacks them. */
export const buildVencord = (included: Included, edition: Edition, custom = CUSTOM_PLUGINS): Promise<Bundle> =>
    buildSource(included, edition, custom, "scripts/build/build.mjs", ["--disable-updater"], (dist, version, { revision }) => createBundle(dist, { version, vencordRevision: revision, builtAt: new Date().toISOString() }));

/** Builds Vencord's extension for browsers based on Chromium, under this project's name. Returns its files. */
export const buildExtension = (included: Included, edition: Edition, custom = CUSTOM_PLUGINS) =>
    buildSource(included, edition, custom, "scripts/build/buildWeb.mjs", [], (dist, version, { vencordVersion }) => readExtension(dist, version, vencordVersion, readFileSync(LICENSES, "utf8")));
