/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** Builds a minimal flat asar archive (header pickle + concatenated files). */
export function buildAsar(files: Record<string, string>): Buffer {
    let offset = 0;
    const entries: Record<string, { size: number; offset: string; }> = {};
    const bodies: Buffer[] = [];
    for (const [name, text] of Object.entries(files)) {
        const body = Buffer.from(text, "utf8");
        entries[name] = { size: body.length, offset: String(offset) };
        offset += body.length;
        bodies.push(body);
    }
    const json = Buffer.from(JSON.stringify({ files: entries }), "utf8");
    const padded = Math.ceil(json.length / 4) * 4;
    const header = Buffer.alloc(16 + padded);
    header.writeUInt32LE(4, 0);
    header.writeUInt32LE(8 + padded, 4);
    header.writeUInt32LE(4 + padded, 8);
    header.writeUInt32LE(json.length, 12);
    json.copy(header, 16);
    return Buffer.concat([header, ...bodies]);
}
