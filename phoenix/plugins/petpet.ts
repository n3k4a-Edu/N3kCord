/*
 * Vencord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { setImmediate } from "node:timers/promises";
import { inflateSync } from "node:zlib";

import { parseCommand } from "../engine/commands.ts";
import { type Context, definePhoenixPlugin, type RestRequest } from "../engine/types.ts";
import { answerPrivately, get, guildIdOf, idIn, SENT_MESSAGES } from "./_shared.ts";
import { uploadFile } from "./shared/files.ts";
import { loadMessage } from "./shared/messages.ts";
import { avatarUrl } from "./shared/overlay.ts";
import { memberOf } from "./shared/roles.ts";
import { isDiscordFile, loadFile } from "./shared/system.ts";

const FRAMES = 10;
const DEFAULT_DELAY = 20;
const DEFAULT_RESOLUTION = 128;
const MAX_RESOLUTION = 512;
const MAX_BYTES = 8_000_000;
/** For when Discord did not make the picture smaller. */
const MAX_PIXELS = 2048 * 2048;
/** The engine sends the command as it was typed after 10 seconds. */
const MAX_WAIT_MS = 8500;
/** The last colour stands for no colour. */
const TRANSPARENT = 255;

const USAGE = "`.petpet <@user>`, or `.petpet` as a reply to a message with a picture, or `.petpet <link to a picture on Discord>`. After it you can write `delay=20` (milliseconds for each frame, at least 20), `resolution=128` (16 to 512) and `no-server-pfp`.";

/** Something that the user can do about it, shown as it is. */
class Problem extends Error { }

interface Picture { width: number; height: number; /** RGBA. */ data: Uint8Array; }

/** Reads the PNG files that Discord makes. */
export function readPng(file: Buffer): Picture {
    if (file.readUInt32BE(0) !== 0x89504E47) throw new Problem("This picture could not be read.");
    let header: Buffer | undefined, palette: Buffer = Buffer.alloc(0), alphas: Buffer = Buffer.alloc(0);
    const parts: Buffer[] = [];
    for (let pos = 8; pos + 8 <= file.length;) {
        const length = file.readUInt32BE(pos), type = file.toString("latin1", pos + 4, pos + 8), chunk = file.subarray(pos + 8, pos + 8 + length);
        if (type === "IHDR") header = chunk;
        else if (type === "PLTE") palette = chunk;
        else if (type === "tRNS") alphas = chunk;
        else if (type === "IDAT") parts.push(chunk);
        pos += length + 12;
    }
    const width = header?.readUInt32BE(0) ?? 0, height = header?.readUInt32BE(4) ?? 0, [depth, type, , , isInterlaced] = header?.subarray(8) ?? [];
    const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
    if (!width || !height || width * height > MAX_PIXELS || !channels || isInterlaced) throw new Problem("This picture could not be read.");

    const step = Math.max(1, channels * depth / 8), stride = Math.ceil(width * channels * depth / 8);
    const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: (stride + 1) * height });
    const data = new Uint8Array(width * height * 4);
    let above = new Uint8Array(stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)], row = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
        for (let i = 0; i < stride; i++) {
            const left = i < step ? 0 : row[i - step], up = above[i], corner = i < step ? 0 : above[i - step];
            if (filter === 1) row[i] += left;
            else if (filter === 2) row[i] += up;
            else if (filter === 3) row[i] += (left + up) >> 1;
            else if (filter === 4) {
                const guess = left + up - corner, toLeft = Math.abs(guess - left), toUp = Math.abs(guess - up), toCorner = Math.abs(guess - corner);
                row[i] += toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
            }
        }
        above = row;
        // The higher byte of two is enough
        const sample = (i: number) => depth === 16 ? row[i * 2] : depth === 8 ? row[i] : row[i * depth >> 3] >> 8 - depth - i * depth % 8 & (1 << depth) - 1;
        const gray = 255 / ((1 << Math.min(depth, 8)) - 1);
        for (let x = 0; x < width; x++) {
            const i = x * channels, at = (y * width + x) * 4;
            if (type === 3) data.set([...palette.subarray(sample(i) * 3, sample(i) * 3 + 3), alphas[sample(i)] ?? 255], at);
            else if (channels < 3) data.set([sample(i) * gray, sample(i) * gray, sample(i) * gray, channels === 2 ? sample(i + 1) : 255], at);
            else data.set([sample(i), sample(i + 1), sample(i + 2), channels === 4 ? sample(i + 3) : 255], at);
        }
    }
    return { width, height, data };
}

/** Draws a picture into a part of a square one, in the place of what was there. */
function drawPicture(to: Uint8Array, size: number, { width, height, data }: Picture, left: number, top: number, w: number, h: number) {
    for (let y = Math.max(0, Math.round(top)); y < Math.min(size, Math.round(top + h)); y++) {
        for (let x = Math.max(0, Math.round(left)); x < Math.min(size, Math.round(left + w)); x++) {
            // The average of all pixels that become this one, or the nearest one of a small picture
            const x0 = Math.min(width - 1, Math.floor((x - left) / w * width)), x1 = Math.max(x0 + 1, Math.min(width, Math.floor((x + 1 - left) / w * width)));
            const y0 = Math.max(0, Math.min(height - 1, Math.floor((y - top) / h * height))), y1 = Math.max(y0 + 1, Math.min(height, Math.floor((y + 1 - top) / h * height)));
            let r = 0, g = 0, b = 0, a = 0, count = 0;
            for (let v = y0; v < y1; v++) for (let u = Math.max(0, x0); u < x1; u++) {
                const i = (v * width + u) * 4, alpha = data[i + 3];
                r += data[i] * alpha; g += data[i + 1] * alpha; b += data[i + 2] * alpha; a += alpha; count++;
            }
            if (a) to.set([r / a, g / a, b / a, a / count], (y * size + x) * 4);
        }
    }
}

// The hand is drawn for N3kCord instead of loaded from the internet as in Vencord, as lines with round ends: from, to
// and thickness.
type Line = [x1: number, y1: number, x2: number, y2: number, radius: number];
const HAND: Line[][] = [
    [[0.30, 0.02, 0.17, 0.19, 0.045]],
    [[0.40, 0.02, 0.29, 0.25, 0.048]],
    [[0.50, 0.02, 0.42, 0.28, 0.048]],
    [[0.59, 0.02, 0.55, 0.26, 0.045]],
    [[0.68, 0.02, 0.73, 0.17, 0.042]],
    [[0.34, 0.02, 0.62, 0.02, 0.085], [0.60, 0.00, 1.05, -0.32, 0.085]]
];

function distance(x: number, y: number, line: Line) {
    const x1 = line[0], y1 = line[1], x2 = line[2], y2 = line[3], radius = line[4];
    const dx = x2 - x1, dy = y2 - y1, along = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - x1 - along * dx, y - y1 - along * dy) - radius;
}

/** Draws the hand, which goes down by `press` and gets wider. All lengths are parts of the picture's size. */
function drawHand(to: Uint8Array, size: number, press: number) {
    const outline = 0.012, soft = 0.7 / size;
    for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
        const x = 0.5 + ((px + 0.5) / size - 0.5) / (1 + press * 0.35), y = (py + 0.5) / size - press;
        for (const lines of HAND) {
            let d = Infinity;
            for (const line of lines) d = Math.min(d, distance(x, y, line));
            if (d > outline + soft) continue;
            const at = (py * size + px) * 4, ink = Math.max(0, Math.min(1, (d + outline + soft) / (2 * soft))), cover = Math.max(0, Math.min(1, (outline + soft - d) / (2 * soft)));
            const alpha = to[at + 3] / 255, light = 255 * (1 - ink) + 30 * ink;
            for (let i = 0; i < 3; i++) to[at + i] = alpha ? to[at + i] * (1 - cover) + light * cover : light;
            to[at + 3] = Math.max(to[at + 3], cover * 255);
        }
    }
}

export function drawFrame(picture: Picture, size: number, frame: number) {
    const data = new Uint8Array(size * size * 4);
    const j = frame < FRAMES / 2 ? frame : FRAMES - frame;
    const width = 0.8 + j * 0.02, height = 0.8 - j * 0.05;
    drawPicture(data, size, picture, ((1 - width) * 0.5 + 0.1) * size, (1 - height - 0.08) * size, width * size, height * size);
    drawHand(data, size, j * 0.045);
    return data;
}

const toKey = (r: number, g: number, b: number) => (r & 0xF8) << 8 | (g & 0xFC) << 3 | b >> 3;

/** Up to 255 colours that fit the picture, by halving the group with the widest range again and again. */
function getPalette(data: Uint8Array) {
    const counts = new Map<number, number[]>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        const key = toKey(data[i], data[i + 1], data[i + 2]), known = counts.get(key);
        if (known) known[3]++;
        else counts.set(key, [data[i], data[i + 1], data[i + 2], 1]);
    }
    const rangeOf = (colors: number[][]) => [0, 1, 2].map(i => {
        let min = 255, max = 0;
        for (const color of colors) { min = Math.min(min, color[i]); max = Math.max(max, color[i]); }
        return max - min;
    });
    const groups = [{ colors: [...counts.values()], range: rangeOf([...counts.values()]) }];
    while (groups.length < TRANSPARENT) {
        const widest = groups.reduce((a, b) => Math.max(...b.range) * Math.sqrt(b.colors.length) > Math.max(...a.range) * Math.sqrt(a.colors.length) ? b : a);
        if (widest.colors.length < 2) break;
        const channel = widest.range.indexOf(Math.max(...widest.range)), colors = widest.colors.toSorted((a, b) => a[channel] - b[channel]);
        const halves = [colors.slice(0, colors.length >> 1), colors.slice(colors.length >> 1)];
        groups.splice(groups.indexOf(widest), 1, ...halves.map(half => ({ colors: half, range: rangeOf(half) })));
    }
    return groups.filter(({ colors }) => colors.length).map(({ colors }) => {
        const total = colors.reduce((sum, color) => sum + color[3], 0);
        return [0, 1, 2].map(i => Math.round(colors.reduce((sum, color) => sum + color[i] * color[3], 0) / total));
    });
}

function toIndexes(data: Uint8Array, palette: number[][], cache: Map<number, number>) {
    return new Uint8Array(data.length / 4).map((_, pixel) => {
        const r = data[pixel * 4], g = data[pixel * 4 + 1], b = data[pixel * 4 + 2];
        if (data[pixel * 4 + 3] < 128) return TRANSPARENT;
        const key = toKey(r, g, b), known = cache.get(key);
        if (known !== undefined) return known;
        let nearest = 0, best = Infinity;
        palette.forEach((color, i) => {
            const difference = (color[0] - r) ** 2 + (color[1] - g) ** 2 + (color[2] - b) ** 2;
            if (difference < best) { best = difference; nearest = i; }
        });
        cache.set(key, nearest);
        return nearest;
    });
}

/** The compression of GIF, in its blocks of up to 255 bytes. */
function compress(indexes: Uint8Array) {
    const CLEAR = 256, END = 257, bytes: number[] = [];
    let table = new Map<number, number>(), next = 258, width = 9, bits = 0, count = 0;
    const write = (code: number) => {
        bits |= code << count;
        count += width;
        for (; count >= 8; count -= 8, bits >>>= 8) bytes.push(bits & 0xFF);
    };
    write(CLEAR);
    let prefix = indexes[0];
    for (const index of indexes.subarray(1)) {
        const known = table.get(prefix << 8 | index);
        if (known !== undefined) {
            prefix = known;
            continue;
        }
        write(prefix);
        if (next === 4096) {
            write(CLEAR);
            table = new Map();
            next = 258;
            width = 9;
        } else {
            if (next === 1 << width) width++;
            table.set(prefix << 8 | index, next++);
        }
        prefix = index;
    }
    write(prefix);
    write(END);
    if (count) bytes.push(bits & 0xFF);
    const blocks: Buffer[] = [Buffer.from([8])];
    for (let i = 0; i < bytes.length; i += 255) blocks.push(Buffer.from([Math.min(255, bytes.length - i)]), Buffer.from(bytes.slice(i, i + 255)));
    return Buffer.concat([...blocks, Buffer.from([0])]);
}

/** Makes the GIF, which repeats forever. */
export async function createGif(picture: Picture, size: number, delay: number) {
    const word = (value: number) => [value & 0xFF, value >> 8];
    const colors = Buffer.alloc(256 * 3), cache = new Map<number, number>(), frames: Buffer[] = [];
    let palette: number[][] = [];
    for (let i = 0; i < FRAMES; i++) {
        // All of Phoenix's traffic goes through this process, so it gets its turn before each frame
        await setImmediate();
        const frame = drawFrame(picture, size, i);
        // The picture and the hand are fully visible in the first one
        if (i === 0) {
            palette = getPalette(frame);
            palette.forEach((color, n) => colors.set(color, n * 3));
        }
        frames.push(
            // Cleared before the next one, and with a colour that is transparent
            Buffer.from([0x21, 0xF9, 4, 2 << 2 | 1, ...word(Math.round(delay / 10)), TRANSPARENT, 0]),
            Buffer.from([0x2C, 0, 0, 0, 0, ...word(size), ...word(size), 0]), compress(toIndexes(frame, palette, cache))
        );
    }
    return Buffer.concat([
        Buffer.from("GIF89a"), Buffer.from([...word(size), ...word(size), 0xF7, TRANSPARENT, 0]), colors,
        Buffer.from([0x21, 0xFF, 11]), Buffer.from("NETSCAPE2.0"), Buffer.from([3, 1, 0, 0, 0]),
        ...frames,
        Buffer.from([0x3B])
    ]);
}

/** Discord's own servers turn every picture into a PNG, and the first frame of a moving one. */
function asPng(address: string, width?: number, height?: number) {
    const url = new URL(address), scale = width && height ? Math.min(1, MAX_RESOLUTION / Math.max(width, height)) : 0;
    url.host = "media.discordapp.net";
    url.searchParams.set("format", "png");
    if (width && height && scale) {
        url.searchParams.set("width", String(Math.max(1, Math.round(width * scale))));
        url.searchParams.set("height", String(Math.max(1, Math.round(height * scale))));
    }
    return url.href;
}

async function loadPicture(address: string) {
    const file = await loadFile(address, MAX_BYTES), [width, height] = [file.readUInt32BE(16), file.readUInt32BE(20)];
    // The size of a linked picture is only known now
    return Math.max(width, height) > MAX_RESOLUTION ? loadFile(asPng(address, width, height), MAX_BYTES) : file;
}

async function findPicture(context: Context<any>, channelId: string, word: string | undefined, replyTo: string | null, isServerPictureWanted: boolean, size: number) {
    const userId = idIn(word);
    if (userId) {
        const guildId = isServerPictureWanted ? await guildIdOf(context, channelId) : null;
        const [user, member] = await Promise.all([context.cache.users.get(userId) ?? get(context, `/users/${userId}`), guildId ? memberOf(context, guildId, userId) : null]);
        if (!user) throw new Problem("Discord does not know this user.");
        return avatarUrl(user, size > 256 ? 512 : size > 128 ? 256 : 128, guildId, member);
    }
    if (word) {
        const url = word.replace(/^<(.*)>$/, "$1");
        if (!isDiscordFile(url)) throw new Problem(`Only pictures on Discord work, so send the picture first.\n${USAGE}`);
        return asPng(url);
    }
    if (replyTo === null) throw new Problem(USAGE);
    const message = await loadMessage(context, channelId, replyTo);
    const picture = message?.attachments?.find(({ content_type, width, url }: any) => width && /^image\//.test(content_type ?? "image/") && isDiscordFile(url));
    if (!picture) throw new Problem("The message has no picture that was uploaded to Discord.");
    return asPng(picture.url, picture.width, picture.height);
}

async function pet(context: Context<any>, channelId: string, args: string[], body: any) {
    const options = Object.fromEntries(args.flatMap(word => {
        const [, name, value] = /^(delay|resolution)=(\d{1,5})$/.exec(word) ?? [];
        return name ? [[name, Number(value)]] : [];
    }));
    const words = args.filter(word => word !== "no-server-pfp" && !/^(?:delay|resolution)=\d{1,5}$/.test(word));
    const { delay = DEFAULT_DELAY, resolution = DEFAULT_RESOLUTION } = options;
    if (words.length > 1 || delay < 20 || resolution < 16 || resolution > MAX_RESOLUTION) throw new Problem(USAGE);
    if (body.attachments?.length) throw new Problem("Send the picture first and then reply to it with `.petpet`.");

    const replyTo = body.message_reference?.message_id == null ? null : String(body.message_reference.message_id);
    const address = await findPicture(context, channelId, words[0], replyTo, !args.includes("no-server-pfp"), resolution);
    const gif = await createGif(readPng(await loadPicture(address)), resolution, delay);
    const upload = await uploadFile(context, channelId, "petpet.gif", gif);
    if ("problem" in upload) throw new Problem(upload.problem);
    return { content: "", attachments: [{ id: "0", filename: "petpet.gif", uploaded_filename: upload.name }] };
}

async function answer(request: RestRequest, args: string[], context: Context<any>) {
    const { promise, resolve } = Promise.withResolvers<null>();
    const cancel = context.after(MAX_WAIT_MS, () => resolve(null));
    try {
        const message = await Promise.race([pet(context, request.route.split("/")[2], args, request.body), promise]);
        if (!message) return answerPrivately(request, "This took too long. Try again in a few seconds.");
        Object.assign(request.body, message);
    } catch (error) {
        return answerPrivately(request, error instanceof Problem ? error.message : "This did not work. Try again in a few seconds.");
    } finally {
        cancel();
    }
}

// It is not in `commands`, because the answer to those is never sent. Here the user's own message goes on with the GIF
// in the place of the command.
export default definePhoenixPlugin({
    name: "petpet",
    description: "Send .petpet @user to send a headpet gif of their avatar, or reply to a picture with .petpet. It is sent at once, as there is no message box to put it into. You can add delay=, resolution= and no-server-pfp. Only pictures on Discord work, and the hand is drawn for N3kCord",
    authors: ["n3k4a-Edu", "Ven", "u32"],
    vencord: "petpet",
    needsCache: true,
    requests: SENT_MESSAGES,

    onRequest(request, context) {
        const command = parseCommand(request.body?.content);
        return command?.name === "petpet" ? answer(request, command.args, context) : undefined;
    }
});
