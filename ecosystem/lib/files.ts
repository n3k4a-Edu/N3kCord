/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { cpSync, lstatSync, readdirSync, renameSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Deletes a file or folder, but only unlinks folder links inside it.
 * fs.rmSync in Electron 45 (Node 24.24) deletes what a junction points at, which could be a person's own files.
 */
export function removeTree(path: string) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isDirectory()) return unlinkSync(path);
    for (const name of readdirSync(path)) removeTree(join(path, name));
    rmdirSync(path);
}

/** Deletes a work folder. A program that just ended can hold a file for a moment, and leftovers must not hide the real result. */
export async function discard(path: string) {
    for (let i = 0; i < 15; i++) {
        try {
            return removeTree(path);
        } catch {
            await sleep(200);
        }
    }
}

/** Moves a folder. An antivirus program can hold files that were just written. */
export async function moveTree(from: string, to: string) {
    for (let i = 0; ; i++) {
        try {
            return renameSync(from, to);
        } catch (e) {
            if (i === 15) throw e;
            await sleep(200);
        }
    }
}

/** Copies a folder with the contents of links instead of the links. */
export const copyTree = (from: string, to: string, filter?: (path: string) => boolean) => cpSync(from, to, { recursive: true, dereference: true, filter });
