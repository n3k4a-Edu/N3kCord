/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import { REPO } from "./paths.ts";

const { GIFEncoder, quantize, applyPalette } = createRequire(join(REPO, "package.json"))("gifenc");

/** Decodes the 8-bit RGB and RGBA PNGs that Chromium and .NET write. */
function decodePng(file: string) {
    const data = readFileSync(file);
    const width = data.readUInt32BE(16), height = data.readUInt32BE(20), channels = ({ 2: 3, 6: 4 } as Record<number, number>)[data[25]];
    if (data[24] !== 8 || !channels || data[28]) throw new Error(`${file} is not an 8-bit RGB or RGBA PNG`);
    const parts: Buffer[] = [];
    for (let at = 8; at < data.length;) {
        const length = data.readUInt32BE(at);
        if (data.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(data.subarray(at + 8, at + 8 + length));
        at += length + 12;
    }
    const raw = inflateSync(Buffer.concat(parts)), stride = width * channels, pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        for (let x = 0; x < stride; x++) {
            const i = y * stride + x, left = x >= channels ? pixels[i - channels] : 0, up = y ? pixels[i - stride] : 0, corner = y && x >= channels ? pixels[i - stride - channels] : 0;
            const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
            pixels[i] = raw[y * (stride + 1) + 1 + x] + [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][filter];
        }
    }
    const rgba = new Uint8Array(width * height * 4).fill(255);
    for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = pixels[i * channels + c];
    return { width, height, rgba };
}

/** Joins real screenshots into a GIF. Each frame says how long it stays, in milliseconds. */
export function writeGif(file: string, frames: { png: string; ms: number; }[]) {
    const gif = GIFEncoder();
    for (const { png, ms } of frames) {
        const { width, height, rgba } = decodePng(png), palette = quantize(rgba, 256);
        gif.writeFrame(applyPalette(rgba, palette), width, height, { palette, delay: ms });
    }
    gif.finish();
    writeFileSync(file, gif.bytes());
}
