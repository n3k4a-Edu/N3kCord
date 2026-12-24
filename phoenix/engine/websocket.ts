/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { randomBytes } from "node:crypto";

export const TEXT = 1;
export const BINARY = 2;
export const CLOSE = 8;
/** More than the largest account's READY. Without a limit, one connection could take all memory. */
export const MAX_MESSAGE = 256 * 1024 * 1024;

/** A data message put together from its fragments, or one control frame (opcode 8 and up). */
export interface Message {
    opcode: number;
    /** Whether an extension changed the payload, for example permessage-deflate. */
    extended: boolean;
    payload: Buffer;
    /** The frames exactly as they came. */
    raw: Buffer[];
}

/** Applies the mask, or removes it. Returns a copy. */
function mask(payload: Buffer, key: Buffer) {
    const masked = Buffer.allocUnsafe(payload.length);
    for (let index = 0; index < payload.length; index++) masked[index] = payload[index] ^ key[index & 3];
    return masked;
}

/** Reads the first frame of `data`. Returns how many bytes it needs when there are too few. */
function readFrame(data: Buffer) {
    if (data.length < 2) return 2;
    const masked = data[1] >= 128;
    const short = data[1] & 127;
    const header = 2 + (short === 127 ? 8 : short === 126 ? 2 : 0) + (masked ? 4 : 0);
    if (data.length < header) return header;

    const size = short === 127 ? Number(data.readBigUInt64BE(2)) : short === 126 ? data.readUInt16BE(2) : short;
    const end = header + size;
    if (size > MAX_MESSAGE) throw new Error("WebSocket frame is too large");
    if (data.length < end) return end;

    const payload = data.subarray(header, end);
    return {
        fin: data[0] >= 128,
        extended: (data[0] & 0x70) !== 0,
        opcode: data[0] & 15,
        payload: masked ? mask(payload, data.subarray(header - 4, header)) : payload,
        raw: data.subarray(0, end)
    };
}

/** Returns a function that takes a connection's bytes as they arrive and gives the messages they complete (RFC 6455). */
export function createMessageReader(): (chunk: Buffer) => Message[] {
    let chunks: Buffer[] = [];
    let size = 0;
    let needed = 2;
    let partial: { opcode: number; extended: boolean; size: number; payloads: Buffer[]; raw: Buffer[]; } | null = null;

    return chunk => {
        chunks.push(chunk);
        size += chunk.length;
        // Joining on every chunk would copy a big frame again and again.
        if (size < needed) return [];

        let data = chunks.length === 1 ? chunk : Buffer.concat(chunks, size);
        const messages: Message[] = [];
        while (true) {
            const frame = readFrame(data);
            if (typeof frame === "number") {
                needed = frame;
                break;
            }
            data = data.subarray(frame.raw.length);
            const { fin, extended, opcode, payload, raw } = frame;
            if (opcode >= 8) {
                messages.push({ opcode, extended, payload, raw: [raw] });
                continue;
            }
            if ((opcode === 0) !== (partial !== null)) throw new Error("WebSocket fragments are out of order");
            partial ??= { opcode, extended, size: 0, payloads: [], raw: [] };
            partial.size += raw.length;
            if (partial.size > MAX_MESSAGE) throw new Error("WebSocket message is too large");
            partial.payloads.push(payload);
            partial.raw.push(raw);
            if (!fin) continue;
            messages.push({
                opcode: partial.opcode,
                extended: partial.extended,
                payload: partial.payloads.length === 1 ? payload : Buffer.concat(partial.payloads),
                raw: partial.raw
            });
            partial = null;
        }
        chunks = data.length ? [data] : [];
        size = data.length;
        return messages;
    };
}

/** Writes one unfragmented frame. Clients must mask what they send, servers must not. */
export function writeFrame(opcode: number, payload: Buffer, masked: boolean): Buffer {
    const { length } = payload;
    const extra = length > 0xffff ? 8 : length > 125 ? 2 : 0;
    const header = Buffer.alloc(2 + extra);
    header[0] = 128 | opcode;
    header[1] = (masked ? 128 : 0) | (extra === 8 ? 127 : extra === 2 ? 126 : length);
    if (extra === 8) header.writeBigUInt64BE(BigInt(length), 2);
    else if (extra === 2) header.writeUInt16BE(length, 2);
    if (!masked) return Buffer.concat([header, payload]);
    const key = randomBytes(4);
    return Buffer.concat([header, key, mask(payload, key)]);
}
