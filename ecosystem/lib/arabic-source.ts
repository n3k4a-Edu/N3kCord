/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Vencord Arabic is made by other people and changes on its own. Its Arabic text is only data, so the app takes it straight
// from there. Its plugins are code that runs in Discord, so the app only says that they changed, and a new N3kCord brings
// them after somebody read them. ecosystem/arabic.json has what was read last.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { removeTree } from "./files.ts";
import { ARABIC_FILE, HOME } from "./paths.ts";
import { getJson } from "./releases.ts";

export interface Seen {
    repo: string;
    revision: string;
    /** Git's id of the file with the Arabic text. */
    text: string;
    /** One id for the rest of ArabicUI. */
    arabicCode: string;
    /** The plugins that N3kCord includes, by their folder there, with Git's id of the folder. */
    plugins: Record<string, { id: string; tree: string; }>;
    /** Folders that official Vencord does not have and that were left out. */
    others: string[];
}
export interface ArabicText { sha: string; revision: string; }

const DIR = join(HOME, "vencord-arabic"), TEXT = join(DIR, "text.json"), RECORD = join(DIR, "record.json");
const TEXT_PATH = "locales/discord/en-text/_all.json";
const MAX_BYTES = 8_000_000, MIN_PHRASES = 1000;

export const readSeen = (): Seen => JSON.parse(readFileSync(ARABIC_FILE, "utf8"));

/** The text that was downloaded, unless this app came with a newer look at Vencord Arabic. */
export function downloadedText(): ArabicText & { file: string; } | null {
    if (!existsSync(RECORD) || !existsSync(TEXT)) return null;
    const { after, ...text } = JSON.parse(readFileSync(RECORD, "utf8"));
    return after === readSeen().revision ? { ...text, file: TEXT } : null;
}

interface Entry { path: string; type: "blob" | "tree"; sha: string; }
const list = async (repo: string, revision: string, path: string, query = ""): Promise<Entry[]> =>
    (await getJson(`https://api.github.com/repos/${repo}/git/trees/${revision}:${path}${query}`)).tree;

/** One id for everything in ArabicUI except the text, which the app can take by itself. */
const codeId = (entries: Entry[]) => createHash("sha1").update(entries.filter(({ path, type }) => type === "blob" && !path.startsWith("locales/discord/en-text/"))
    .map(({ path, sha }) => `${path} ${sha}\n`).sort().join("")).digest("hex");

/** What Vencord Arabic has now, or had at a commit, that this app does not. `official` has the plugins of official Vencord. */
export async function checkArabic(official: string, at = "main", seen = readSeen()) {
    const { sha: revision } = await getJson(`https://api.github.com/repos/${seen.repo}/commits/${at}`);
    if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error("GitHub returned an invalid commit");
    const entries = (await list(seen.repo, revision, "src/plugins")).filter(({ type, path }) => type === "tree" && !path.startsWith("_"));
    const folders = Object.fromEntries(entries.map(({ path, sha }) => [path, sha])), known = new Set([...readdirSync(official), ...Object.keys(seen.plugins), ...seen.others]);
    const now = { text: seen.text, arabicCode: seen.arabicCode };
    if (folders.arabicUi && folders.arabicUi !== seen.plugins.arabicUi.tree) {
        const files = await list(seen.repo, revision, "src/plugins/arabicUi", "?recursive=1");
        now.text = files.find(({ path }) => path === TEXT_PATH)?.sha ?? seen.text;
        now.arabicCode = codeId(files);
    }
    const isChanged = (folder: string) => folder === "arabicUi" && folders[folder] ? now.arabicCode !== seen.arabicCode : folders[folder] !== seen.plugins[folder].tree;
    return {
        revision, folders, now,
        changed: Object.keys(seen.plugins).filter(isChanged).map(folder => seen.plugins[folder].id),
        // The names come from someone else, and are shown in the app and on GitHub
        added: Object.keys(folders).filter(folder => !known.has(folder)).map(folder => /^[\w.-]{1,60}$/.test(folder) ? folder : "(a folder with an unusual name)"),
        text: now.text === (downloadedText()?.sha ?? seen.text) ? null : { sha: now.text, revision } as ArabicText
    };
}

function readText(data: Buffer, sha: string) {
    // The same way in which Git makes the id of a file
    if (data.length > MAX_BYTES || createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex") !== sha) throw new Error("The Arabic text does not match its checksum and was discarded");
    const phrases = Object.entries(JSON.parse(data.toString("utf8")));
    if (phrases.length < MIN_PHRASES || !phrases.every(([, arabic]) => typeof arabic === "string")) throw new Error("The Arabic text has another form than expected and was discarded");
    return JSON.stringify(Object.fromEntries(phrases));
}

/** Downloads the Arabic text. `use` runs with it in place, and a failure there puts the previous one back. */
export async function downloadText({ sha, revision }: ArabicText, use: () => Promise<void>) {
    const seen = readSeen(), res = await fetch(`https://raw.githubusercontent.com/${seen.repo}/${revision}/src/plugins/arabicUi/${TEXT_PATH}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Downloading the Arabic text failed with ${res.status}`);
    const text = readText(Buffer.from(await res.arrayBuffer()), sha), previous = `${DIR}.previous`;
    removeTree(previous);
    if (existsSync(DIR)) renameSync(DIR, previous);
    try {
        mkdirSync(DIR, { recursive: true });
        writeFileSync(TEXT, text);
        writeFileSync(RECORD, JSON.stringify({ sha, revision, after: seen.revision }));
        await use();
    } catch (e) {
        removeTree(DIR);
        if (existsSync(previous)) renameSync(previous, DIR);
        throw e;
    }
    removeTree(previous);
}
