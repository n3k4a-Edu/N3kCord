/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, parse } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const SYSTEM = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const DOWNLOADS = "{374DE290-123F-4565-9164-39C4925E467B}";
const READ_AND_COPY = "Set-Clipboard -Value ([IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8).ReadToEnd())";
/** What Explorer reads by itself to draw a folder, or opens without showing what it is. */
const ACTIVE_NAME = /^desktop\.ini$|\.(?:lnk|url|scf|local|library-ms|searchconnector-ms|search-ms|settingcontent-ms|website|pif)$/i;
const FILE_HOSTS = ["cdn.discordapp.com", "media.discordapp.net"];

/** Whether an address is one of Discord's for files that people sent. Nothing else may be loaded because a message says so. */
export function isDiscordFile(address: unknown): address is string {
    const url = typeof address === "string" && URL.canParse(address) ? new URL(address) : null;
    return url?.protocol === "https:" && FILE_HOSTS.includes(url.host) && !url.username;
}

/** Loads a file of Discord's, and fails if it is bigger than `max` bytes. */
export async function loadFile(address: string, max: number) {
    const response = await openFile(address);
    if (Number(response.headers.get("content-length")) > max) throw new Error("The file is too big");
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of response.body!) {
        size += part.length;
        if (size > max) throw new Error("The file is too big");
        parts.push(Buffer.from(part));
    }
    return Buffer.concat(parts);
}

async function openFile(address: string) {
    if (!isDiscordFile(address)) throw new Error("Not a file of Discord's");
    const response = await fetch(address, { redirect: "error", signal: AbortSignal.timeout(10 * 60_000) });
    if (!response.ok || !response.body) throw new Error(`The file could not be loaded (${response.status})`);
    return response;
}

/** A name from a message that is safe as the name of a new file. */
export function toFileName(name: string) {
    const { name: stem, ext } = parse(name
        // Also what turns text around, so that "exe.png" cannot be a program
        .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, "_")
        .replace(/[. ]+$/, ""));
    const isReserved = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(stem);
    const safe = `${isReserved ? "_" : ""}${stem.slice(0, 150) || "file"}${ext.slice(0, 20)}`;
    return ACTIVE_NAME.test(safe) ? `${safe}.download` : safe;
}

async function downloadsFolder() {
    try {
        const { stdout } = await promisify(execFile)(join(SYSTEM, "reg.exe"), ["query", String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders`, "/v", DOWNLOADS], { windowsHide: true });
        const path = /REG_\w+\s+(.+?)\s*$/m.exec(stdout)?.[1].replace(/%(\w+)%/g, (all, name) => process.env[name] ?? all);
        if (path) return path;
    } catch {
        // It was never moved
    }
    return join(homedir(), "Downloads");
}

/** Puts text into the Windows clipboard. */
function copy(text: string) {
    // clip.exe guesses the encoding, and takes text like "漢字" for something else if no byte of it is zero
    const isClear = /[\0-\xff]/.test(text);
    const [program, args, encoding] = isClear ? ["clip.exe", [], "utf16le"] as const : [String.raw`WindowsPowerShell\v1.0\powershell.exe`, ["-NoProfile", "-Command", READ_AND_COPY], "utf8"] as const;
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const child = spawn(join(SYSTEM, program), args, { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(`${program} ended with ${code}`)));
    child.stdin.end(Buffer.from(text, encoding));
    return promise;
}

/** Loads a file of Discord's into the user's Downloads folder, or another one, without opening it. Returns the name it got. */
async function download(address: string, name: string, folder?: string) {
    const { body } = await openFile(address), dir = folder ?? await downloadsFolder(), { name: stem, ext } = parse(toFileName(name));
    await mkdir(dir, { recursive: true });
    let path = "";
    for (let i = 0; !path; i++) {
        const wanted = join(dir, `${stem}${i ? ` (${i})` : ""}${ext}`);
        try {
            // Takes the name, so that no file is ever replaced
            await (await open(wanted, "wx")).close();
            path = wanted;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
    }
    // Random, as the user can have a file with a name like this too
    const part = `${path}.${randomBytes(6).toString("hex")}.part`;
    try {
        await pipeline(Readable.fromWeb(body as any), createWriteStream(part, { flags: "wx" }));
        // Marks it as a file from the internet, like browsers do. Not every disk can keep that
        if (process.platform === "win32") await writeFile(`${part}:Zone.Identifier`, "[ZoneTransfer]\r\nZoneId=3\r\n").catch(() => { });
        await rename(part, path);
    } catch (error) {
        await Promise.all([part, path].map(file => rm(file, { force: true })));
        throw error;
    }
    return parse(path).base;
}

/** What plugins do on this computer. Tests replace these with `mock.method(system, "copy", ...)`, so that they never touch the clipboard or the disk. */
export const system = { copy, download };
