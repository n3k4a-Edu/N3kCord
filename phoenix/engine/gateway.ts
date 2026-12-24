/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Duplex } from "node:stream";
import { promisify } from "node:util";
import { constants, createInflate, createZstdDecompress, deflate, inflate } from "node:zlib";

import { decodeEtf, encodeEtf } from "./etf.ts";
import { type Hub, ownerOf } from "./hub.ts";
import type { Frame } from "./types.ts";
import { BINARY, CLOSE, createMessageReader, MAX_MESSAGE, type Message, TEXT, writeFrame } from "./websocket.ts";

const inflateMessage = promisify<Buffer, { maxOutputLength: number; }, Buffer>(inflate);
const deflateMessage = promisify<Buffer, { level: number; }, Buffer>(deflate);

/** A name no client knows. It takes the place of a dropped event, so that the client still sees its sequence number. */
const DROPPED_EVENT = "N3KCORD_DROPPED";
const IDENTIFY = 2;
const PRESENCE = 3;
const RESUME = 6;

type Envelope = Pick<Frame, "op" | "t" | "s">;

interface Codec {
    opcode: number;
    /** Reads what decides whether anyone wants a message, without decoding `d`. */
    peek(data: Buffer, fromClient?: boolean): Envelope;
    decode(data: Buffer): Frame;
    /** `like` is an earlier message from the same side. */
    encode(frame: Frame, like?: Envelope): Buffer;
}

function parseJson(data: Buffer): Frame {
    const text = data.toString();
    // JSON.parse would silently round these.
    if (!/[:,[]-?\d{16,}[,}\]]/.test(text)) return JSON.parse(text);
    const parse = JSON.parse as (text: string, reviver: (key: string, value: unknown, context: { source: string; }) => unknown) => Frame;
    return parse(text, (_, value, { source }) =>
        typeof value === "number" && !Number.isSafeInteger(value) && /^-?\d+$/.test(source) ? BigInt(source) : value);
}

function stringifyJson(value: unknown) {
    const { rawJSON } = JSON as unknown as { rawJSON(text: string): unknown; };
    try {
        return JSON.stringify(value);
    } catch {
        // Only bigints get here, and a replacer is too slow to use it every time.
        return JSON.stringify(value, (_, item) => typeof item === "bigint" ? rawJSON(String(item)) : item);
    }
}

const json: Codec = {
    opcode: TEXT,
    peek(data, fromClient) {
        const start = data.toString("latin1", 0, 200);
        const event = !fromClient && /^\{"t":(?:null|"(\w+)"),"s":(null|\d+),"op":(\d+)[,}]/.exec(start);
        if (event) return { op: Number(event[3]), t: event[1] ?? null, s: event[2] === "null" ? null : Number(event[2]) };
        const command = fromClient && /^\{"op":(\d+)[,}]/.exec(start);
        if (command) return { op: Number(command[1]) };
        const { op, t, s } = JSON.parse(data.toString()) as Frame;
        return { op, t, s };
    },
    decode: parseJson,
    encode: frame => Buffer.from(stringifyJson(frame))
};

const etf: Codec = {
    opcode: BINARY,
    peek: data => decodeEtf(data, "d"),
    decode: data => decodeEtf(data),
    encode: encodeEtf
};

/**
 * One compressed stream for a whole connection. What Discord sent is passed on unchanged until something has to be
 * different. From then on the client's decompressor no longer has the same history as Discord's compressor, so everything
 * is sent as stored blocks. They need no history, and size does not matter on the way from this computer to itself.
 */
function createStream(kind: "zlib-stream" | "zstd-stream") {
    const zstd = kind === "zstd-stream";
    const inflater = zstd
        ? createZstdDecompress({ chunkSize: 128 * 1024 })
        : createInflate({ chunkSize: 128 * 1024, flush: constants.Z_SYNC_FLUSH });
    let received: Buffer = Buffer.alloc(0);
    let output: Buffer[] = [];
    let outputSize = 0;
    let fail: (error: Error) => void = () => { };
    let blockSize = zstd ? 128 * 1024 : 0xffff;

    function collect() {
        let part: Buffer | null;
        while ((part = inflater.read()) !== null) {
            output.push(part);
            outputSize += part.length;
        }
        if (outputSize > MAX_MESSAGE) inflater.destroy(new Error("Message is too large"));
    }
    inflater.on("readable", collect);
    inflater.on("error", error => fail(error));

    const stream = {
        /** Whether the client already got something of this stream. */
        started: false,
        /** Whether the client's stream is no longer Discord's. */
        changed: false,
        /** Returns null while a zlib-stream message is not complete. */
        async read(payload: Buffer): Promise<Buffer | null> {
            received = received.length ? Buffer.concat([received, payload]) : payload;
            if (!zstd && (received.length < 4 || received.readUInt32BE(received.length - 4) !== 0xffff)) {
                if (received.length > MAX_MESSAGE) throw new Error("Message is too large");
                return null;
            }
            const data = received;
            received = Buffer.alloc(0);

            await new Promise<void>((resolve, reject) => {
                fail = reject;
                inflater.write(data, error => error ? reject(error) : resolve());
            });
            collect();
            const content = output.length === 1 ? output[0] : Buffer.concat(output);
            output = [];
            outputSize = 0;
            return content;
        },
        /** Remembers the limits of the frame that Discord began. */
        pass(raw: Buffer) {
            const isFirst = !stream.started;
            stream.started = true;
            if (!isFirst || !zstd) return;
            // A block may not be larger than the window. Without a window descriptor 1 KB always fits.
            const windowSize = raw[4] & 0x20 ? 1024 : 2 ** (10 + (raw[5] >> 3));
            blockSize = Math.min(blockSize, windowSize);
        },
        write(content: Buffer) {
            const parts: Buffer[] = [];
            // Headers of a zlib stream, and of a zstd frame with a window of 128 KB and no size or checksum.
            if (!stream.started) parts.push(Buffer.from(zstd ? "28b52ffd0038" : "7801", "hex"));
            stream.started = stream.changed = true;
            for (let at = 0; at < content.length; at += blockSize) {
                const block = content.subarray(at, at + blockSize);
                const header = Buffer.alloc(zstd ? 3 : 5);
                if (zstd) {
                    header.writeUIntLE(block.length * 8, 0, 3);
                } else {
                    header.writeUInt16LE(block.length, 1);
                    header.writeUInt16LE(0xffff - block.length, 3);
                }
                parts.push(header, block);
            }
            // The empty block of a sync flush, by which clients know that a message is complete.
            if (!zstd) parts.push(Buffer.from("000000ffff", "hex"));
            return Buffer.concat(parts);
        },
        close: () => { inflater.destroy(new Error("Connection closed")); }
    };
    return stream;
}

/**
 * Connects the client's gateway connection to Discord's and shows the messages to the plugins. Both sides must have
 * finished their handshake. `url` is the address the client asked for, its query says how messages are encoded.
 */
export function bridgeGateway(options: { client: Duplex; upstream: Duplex; clientHead: Buffer; upstreamHead: Buffer; url: URL; hub: Hub; }): void {
    const { client, upstream, url, hub } = options;
    const encoding = url.searchParams.get("encoding") ?? "json";
    const compression = url.searchParams.get("compress");
    const codec = encoding === "etf" ? etf : json;
    const stream = compression === "zlib-stream" || compression === "zstd-stream" ? createStream(compression) : null;

    /** False when messages are only passed on, because their format is not known. */
    let inspecting = (encoding === "json" || encoding === "etf") && (!compression || stream !== null);
    let closed = false;
    let sequence: number | null = null;
    let lastEvent: Envelope | undefined;
    let lastCommand: Envelope | undefined;
    let held: Buffer[] = [];

    /** One direction. Added messages wait until sign-in is done and the message being handled was sent. */
    const createLane = (socket: Duplex) => ({ socket, busy: false, ended: false, waiting: [] as (() => Buffer)[] });
    type Lane = ReturnType<typeof createLane>;
    const toClient = createLane(client);
    const toDiscord = createLane(upstream);

    async function send({ socket, ended }: Lane, frames: Buffer[]) {
        if (ended || !socket.writable) return;
        socket.cork();
        for (const frame of frames) socket.write(frame);
        socket.uncork();
        if (!socket.writableNeedDrain) return;
        await new Promise<void>(resolve => {
            const done = () => {
                socket.off("drain", done).off("close", done);
                resolve();
            };
            socket.on("drain", done).on("close", done);
        });
    }

    function flush(lane: Lane) {
        while (sequence !== null && !lane.busy && lane.waiting.length) {
            const write = lane.waiting.shift()!;
            try {
                void send(lane, [write()]);
            } catch {
                // A plugin's value that cannot be encoded.
            }
        }
    }

    function add(lane: Lane, write: () => Buffer) {
        if (!inspecting) return;
        lane.waiting.push(write);
        flush(lane);
    }

    const session = inspecting ? hub.open({
        send({ op, d }) {
            if (op === IDENTIFY || op === RESUME) return;
            add(toDiscord, () => writeFrame(codec.opcode, codec.encode({ op, d }, lastCommand), true));
        },
        dispatch({ t, d }) {
            // The client may resume from the last number it saw, so this one repeats it.
            add(toClient, () => {
                const data = codec.encode({ t, s: sequence, op: 0, d }, lastEvent);
                return writeFrame(stream ? BINARY : codec.opcode, stream ? stream.write(data) : data, false);
            });
        }
    }) : null;

    function stopInspecting() {
        if (!inspecting) return;
        inspecting = false;
        toClient.waiting = [];
        toDiscord.waiting = [];
        session!.close();
    }

    /** Gives an event to the plugins. Returns the same buffer when nothing changes, and null to send nothing. */
    async function inspectEvent(content: Buffer): Promise<Buffer | null> {
        try {
            // Payload compression, which the client turns on when it identifies.
            const compressed = content[0] === 0x78;
            const data = compressed ? await inflateMessage(content, { maxOutputLength: MAX_MESSAGE }) : content;
            const envelope = codec.peek(data);
            if (envelope.op !== 0) return content;
            lastEvent = envelope;
            sequence = envelope.s ?? sequence;
            if (!session!.wantsDispatch(envelope.t ?? "")) return content;

            let frame = codec.decode(data);
            const verdict = session!.onDispatch(frame);
            if (verdict === "pass") return content;
            if (verdict === "drop") {
                if (envelope.s == null) return null;
                frame = { t: DROPPED_EVENT, s: envelope.s, op: 0, d: {} };
            }
            frame.s = envelope.s;
            const changed = codec.encode(frame, envelope);
            return compressed ? await deflateMessage(changed, { level: 1 }) : changed;
        } catch {
            return content;
        }
    }

    async function fromDiscord(message: Message) {
        held.push(...message.raw);
        let content: Buffer | null;
        try {
            if (message.extended) throw new Error("Unsupported WebSocket extension");
            content = stream ? await stream.read(message.payload) : message.payload;
        } catch (error) {
            // Discord's own bytes are still right for the client, unless it was moved to another stream.
            if (stream?.changed) throw error;
            stopInspecting();
            await send(toClient, held.splice(0));
            return;
        }
        if (!content) return;
        const raw = held;
        held = [];

        toClient.busy = true;
        const result = await inspectEvent(content);
        if (result === content && !stream?.changed) {
            stream?.pass(message.payload);
            await send(toClient, raw);
        } else if (result) {
            await send(toClient, [writeFrame(message.opcode, stream ? stream.write(result) : result, false)]);
        }
        toClient.busy = false;
        flush(toClient);
        flush(toDiscord);
    }

    /** Gives the client's message to the plugins. Returns the frames to send. */
    function inspectCommand(message: Message): Buffer[] {
        try {
            const envelope = codec.peek(message.payload, true);
            lastCommand = envelope;
            // The hub keeps the presence for plugins that are switched on later
            if (![IDENTIFY, PRESENCE].includes(envelope.op) && !session!.wantsSend(envelope.op)) return message.raw;
            const frame = codec.decode(message.payload);
            if (envelope.op === IDENTIFY) {
                // Also when the client has to sign in again on this connection. Discord closes it if anything comes before READY
                sequence = null;
                session!.belongsTo(ownerOf(String(frame.d.token)));
                if (!frame.d.presence) return message.raw;
                const own: Frame = { op: IDENTIFY, d: { presence: frame.d.presence } };
                if (session!.onSend(own) !== "changed") return message.raw;
                frame.d.presence = own.d.presence;
                return [writeFrame(message.opcode, codec.encode(frame, envelope), true)];
            }
            if (envelope.op === RESUME) {
                // The hub only needs to know which session goes on, not the token beside it.
                session!.onSend({ op: RESUME, d: { session_id: frame.d.session_id } });
                session!.belongsTo(ownerOf(String(frame.d.token)));
                return message.raw;
            }
            const verdict = session!.onSend(frame);
            if (verdict === "pass") return message.raw;
            if (verdict === "drop") return [];
            frame.op = envelope.op;
            return [writeFrame(message.opcode, codec.encode(frame, envelope), true)];
        } catch {
            return message.raw;
        }
    }

    async function fromClient(message: Message) {
        toDiscord.busy = true;
        await send(toDiscord, inspectCommand(message));
        toDiscord.busy = false;
        flush(toDiscord);
    }

    function finish() {
        if (closed) return;
        closed = true;
        stopInspecting();
        stream?.close();
        for (const socket of [client, upstream]) {
            socket.end();
            // The other side may never answer the end of the connection.
            setTimeout(() => socket.destroy(), 2000).unref();
        }
    }

    async function pump(source: Duplex, head: Buffer, lane: Lane, handle: (message: Message) => Promise<void>) {
        const read = createMessageReader();
        async function take(chunk: Buffer) {
            for (const message of read(chunk)) {
                if (closed) return;
                if (message.opcode < CLOSE && inspecting) {
                    await handle(message);
                    continue;
                }
                await send(lane, message.raw);
                if (message.opcode === CLOSE) lane.ended = true;
            }
        }
        try {
            await take(head);
            for await (const chunk of source) await take(chunk);
        } catch {
            // The connection broke or was not a valid WebSocket. The client connects again by itself.
        }
        finish();
    }

    for (const socket of [client, upstream]) socket.on("error", () => { });
    void pump(upstream, options.upstreamHead, toClient, fromDiscord);
    void pump(client, options.clientHead, toDiscord, fromClient);
}
