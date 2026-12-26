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
import { ARABIC_FILE, HOME, SOURCE } from "./paths.ts";
import { getJson } from "./releases.ts";

export interface Seen {
    repo: string;
    revision: string;
    /** Git's id of the file with the Arabic text. */
    text: string;
    /** The plugins that N3kCord includes, by their folder there, with Git's id of the folder. */
    plugins: Record<string, { id: string; tree: string; }>;
    /** Folders that official Vencord does not have and that were left out. */
    others: string[];
}
export interface ArabicText { sha: string; revision: string; }

const DIR = join(HOME, "vencord-arabic"), TEXT = join(DIR, "text.json"), RECORD = join(DIR, "record.json");
const FOLDER = "src/plugins/arabicUi/locales/discord/en-text", FILE = "_all.json";
const MAX_BYTES = 8_000_000, MIN_PHRASES = 1000;

export const readSeen = (): Seen => JSON.parse(readFileSync(ARABIC_FILE, "utf8"));

/** The text that was downloaded, unless this app came with a newer look at Vencord Arabic. */
export function downloadedText(): ArabicText & { file: string; } | null {
    if (!existsSync(RECORD) || !existsSync(TEXT)) return null;
    const { after, ...text } = JSON.parse(readFileSync(RECORD, "utf8"));
    return after === readSeen().revision ? { ...text, file: TEXT } : null;
}

const tree = async (repo: string, revision: string, path: string): Promise<Record<string, string>> =>
    Object.fromEntries((await getJson(`https://api.github.com/repos/${repo}/git/trees/${revision}:${path}`)).tree.map((entry: any) => [entry.path, entry.sha]));

/** What Vencord Arabic has now that this app does not. */
export async function checkArabic(official = join(SOURCE, "src/plugins")) {
    const seen = readSeen(), { sha: revision } = await getJson(`https://api.github.com/repos/${seen.repo}/commits/main`);
    if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error("GitHub returned an invalid commit");
    const folders = await tree(seen.repo, revision, "src/plugins"), known = new Set([...readdirSync(official), ...Object.keys(seen.plugins), ...seen.others]);
    const changed = Object.entries(seen.plugins).filter(([folder, { tree }]) => folders[folder] !== tree);
    const sha = changed.some(([, { id }]) => id === "ArabicUI") && folders.arabicUi ? (await tree(seen.repo, revision, FOLDER))[FILE] : seen.text;
    return {
        revision, folders,
        changed: changed.map(([, { id }]) => id),
        added: Object.keys(folders).filter(folder => !known.has(folder) && !/^_|\.\w+$/.test(folder)),
        text: sha && sha !== (downloadedText()?.sha ?? seen.text) ? { sha, revision } as ArabicText : null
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
    const seen = readSeen(), res = await fetch(`https://raw.githubusercontent.com/${seen.repo}/${revision}/${FOLDER}/${FILE}`, { signal: AbortSignal.timeout(60_000) });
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
