/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type Duplex, duplexPair } from "node:stream";
import { test } from "node:test";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import zlib from "node:zlib";

import { decodeEtf, encodeEtf } from "./etf.ts";
import { bridgeGateway } from "./gateway.ts";
import { createHub, type Hub, type Link, type Session } from "./hub.ts";
import type { Frame } from "./types.ts";
import { createMessageReader, type Message, writeFrame } from "./websocket.ts";

type Verdict = "pass" | "changed" | "drop";
interface Mode { encoding: "json" | "etf"; compress?: "zlib-stream" | "zstd-stream"; payload?: boolean; windowLog?: number; }

const MODES: Mode[] = [
    ...(["json", "etf"] as const).flatMap(encoding => [undefined, "zlib-stream", "zstd-stream"].map(compress => ({ encoding, compress }) as Mode)),
    { encoding: "json", payload: true }
];
const nameOf = ({ encoding, compress, payload }: Mode) => `${encoding} ${payload ? "payload compression" : compress ?? "plain"}`;
/** Atom keys, as Discord writes them. */
const ETF_STYLE = decodeEtf(Buffer.from("83740000000277026f70610a7701747703666f6f", "hex"));

const event = (s: number, t: string, d: unknown): Frame => ({ t, s, op: 0, d });
const HELLO: Frame = { t: null, s: null, op: 10, d: { heartbeat_interval: 41250 } };
const READY = event(1, "READY", { session_id: "abc", user: { id: "1" }, guilds: [] });

/** Discord's side. Each message is one flush of a compressor that lives as long as the connection. */
function createDiscord({ encoding, compress, payload, windowLog }: Mode) {
    const compressor = compress === "zlib-stream" ? zlib.createDeflate() : zlib.createZstdCompress(windowLog ? { params: { [zlib.constants.ZSTD_c_windowLog]: windowLog } } : {});
    const encode = (frame: Frame) => encoding === "etf" ? encodeEtf(frame, ETF_STYLE) : Buffer.from(JSON.stringify(frame));
    return {
        encode,
        async frame(frame: Frame) {
            const data = encode(frame);
            if (payload) return writeFrame(2, zlib.deflateSync(data), false);
            if (!compress) return writeFrame(encoding === "etf" ? 2 : 1, data, false);
            const parts: Buffer[] = [];
            const collect = (part: Buffer) => parts.push(part);
            compressor.on("data", collect);
            compressor.write(data);
            await new Promise<void>(resolve => {
                if (compress === "zlib-stream") (compressor as zlib.Deflate).flush(zlib.constants.Z_SYNC_FLUSH, resolve);
                else (compressor as zlib.ZstdCompress).flush(resolve);
            });
            await setImmediate();
            compressor.off("data", collect);
            return writeFrame(2, Buffer.concat(parts), false);
        }
    };
}

/** The client's side, also with one decompressor for the whole connection. */
function createClient({ encoding, compress, payload }: Mode) {
    const read = createMessageReader();
    const inflater = compress === "zlib-stream" ? zlib.createInflate() : zlib.createZstdDecompress();
    let parts: Buffer[] = [];
    inflater.on("data", part => parts.push(part));
    const received: Buffer[] = [];
    const frames: Frame[] = [];
    const control: Message[] = [];
    return {
        received, frames, control,
        async take(chunk: Buffer) {
            received.push(chunk);
            for (const message of read(chunk)) {
                if (message.opcode >= 8) {
                    control.push(message);
                    continue;
                }
                let data = message.payload;
                if (payload && data[0] === 0x78) data = zlib.inflateSync(data);
                if (compress) {
                    if (compress === "zlib-stream") assert.equal(data.subarray(-4).toString("hex"), "0000ffff");
                    await new Promise<void>((resolve, reject) => {
                        inflater.write(data, error => error ? reject(error) : resolve());
                    });
                    await setImmediate();
                    data = Buffer.concat(parts);
                    parts = [];
                }
                assert.equal(message.opcode, encoding === "json" && !compress && data === message.payload ? 1 : 2);
                frames.push(encoding === "etf" ? decodeEtf(data) : JSON.parse(data.toString()));
            }
        }
    };
}

interface Plugin { dispatches?: string[]; sends?: number[]; onDispatch?(frame: Frame, link: Link): Verdict; onSend?(frame: Frame, link: Link): Verdict; }

function connect(mode: Mode, plugin: Plugin = {}, query?: string, heads: { client?: Buffer; discord?: Buffer; } = {}, realHub?: Hub) {
    const [clientEnd, client] = duplexPair();
    const [discordEnd, upstream] = duplexPair();
    const state = { link: null as Link | null, closes: 0, seen: [] as string[], commands: [] as Frame[] };
    const session: Session = {
        wantsDispatch: t => plugin.dispatches?.includes(t) ?? false,
        wantsSend: op => plugin.sends?.includes(op) ?? false,
        onDispatch(frame) {
            state.seen.push(frame.t!);
            return plugin.onDispatch?.(frame, state.link!) ?? "pass";
        },
        onSend(frame) {
            state.commands.push(structuredClone(frame));
            return plugin.onSend?.(frame, state.link!) ?? "pass";
        },
        belongsTo() { },
        call() { },
        close() { state.closes++; }
    };
    const hub = { open(link: Link) { state.link = link; return session; } } as Hub;
    query ??= `v=9&encoding=${mode.encoding}${mode.compress ? `&compress=${mode.compress}` : ""}`;

    const app = createClient(mode);
    let work = Promise.resolve();
    clientEnd.on("data", chunk => work = work.then(() => app.take(chunk)));
    const sent: Buffer[] = [];
    discordEnd.on("data", chunk => sent.push(chunk));

    bridgeGateway({ client, upstream, clientHead: heads.client ?? Buffer.alloc(0), upstreamHead: heads.discord ?? Buffer.alloc(0), url: new URL(`wss://gateway.discord.gg/?${query}`), hub: realHub ?? hub });
    return {
        state, app, clientEnd, discordEnd, client, upstream,
        /** What Discord got from the client. */
        get sent() { return Buffer.concat(sent); },
        get commands() {
            return createMessageReader()(Buffer.concat(sent)).filter(({ opcode }) => opcode < 8)
                .map(({ payload }) => mode.encoding === "etf" ? decodeEtf(payload) : JSON.parse(payload.toString())) as Frame[];
        },
        async frames(count: number) {
            await until(() => app.frames.length >= count);
            await work;
            return app.frames;
        },
        async settle() {
            await sleep(10);
            await work;
        }
    };
}

async function until(condition: () => boolean) {
    for (let tries = 0; !condition(); tries++) {
        assert.ok(tries < 3000, "Timed out");
        await (tries < 200 ? setImmediate() : sleep(1));
    }
}

const editing: Plugin = {
    dispatches: ["READY", "EDIT", "DROP", "REACT"],
    onDispatch(frame, link) {
        if (frame.t === "DROP") return "drop";
        if (frame.t === "REACT") {
            link.dispatch({ op: 0, t: "ADDED", d: { after: frame.s } });
            return "pass";
        }
        if (frame.t !== "EDIT") return "pass";
        frame.d.content = "changed " + frame.d.content;
        frame.s = 99999;
        return "changed";
    }
};

const EVENTS = [
    HELLO, READY,
    event(2, "PLAIN", { content: "مرحبا hello hello hello" }),
    event(3, "EDIT", { content: "hello hello", list: [1, 2.5, null, true], big: "x".repeat(300) }),
    event(4, "PLAIN", { content: "hello hello hello" }),
    { t: null, s: null, op: 11, d: null } as Frame,
    event(5, "DROP", { content: "hello" }),
    event(6, "REACT", {}),
    event(7, "PLAIN", { content: "hello hello hello", big: "x".repeat(300) })
];
const EDITED = [
    ...EVENTS.slice(0, 3),
    event(3, "EDIT", { ...(EVENTS[3].d as object), content: "changed hello hello" }),
    ...EVENTS.slice(4, 6),
    event(5, "N3KCORD_DROPPED", {}),
    EVENTS[7],
    event(6, "ADDED", { after: 6 }),
    EVENTS[8]
];

for (const mode of MODES) {
    test(`${nameOf(mode)}: passes on the same bytes when nothing is changed`, async () => {
        const discord = createDiscord(mode);
        const bridge = connect(mode, { dispatches: ["READY", "EDIT"], sends: [4] });
        const frames: Buffer[] = [];
        for (const frame of EVENTS) frames.push(await discord.frame(frame));
        const bytes = Buffer.concat(frames);
        bridge.discordEnd.write(bytes);
        assert.deepEqual(await bridge.frames(EVENTS.length), EVENTS);
        assert.deepEqual(Buffer.concat(bridge.app.received), bytes);
        assert.deepEqual(bridge.state.seen, ["READY", "EDIT"]);

        const commands = Buffer.concat([{ op: 1, d: 7 }, { op: 4, d: {} }].map(frame => writeFrame(1, discord.encode(frame), true)));
        bridge.clientEnd.write(commands);
        await until(() => bridge.sent.length >= commands.length);
        assert.deepEqual(bridge.sent, commands);
    });

    test(`${nameOf(mode)}: changes, drops and adds events, split at every byte`, async () => {
        const discord = createDiscord(mode);
        const frames: Buffer[] = [];
        for (const frame of EVENTS) frames.push(await discord.frame(frame));
        const bytes = Buffer.concat(frames);
        const step = bytes.length > 1000 ? 3 : 1;

        const check = async (chunks: Buffer[], discordHead?: Buffer) => {
            const bridge = connect(mode, editing, undefined, { discord: discordHead });
            for (const chunk of chunks) {
                bridge.discordEnd.write(chunk);
                await setImmediate();
            }
            assert.deepEqual(await bridge.frames(EDITED.length), EDITED);
            bridge.client.destroy();
            bridge.upstream.destroy();
        };
        await check([bytes]);
        await check(frames);
        await check([...bytes].map(byte => Buffer.from([byte])));
        await check([], bytes);
        const splits = Array.from({ length: Math.ceil(bytes.length / step) }, (_, index) => index * step);
        await Promise.all(splits.map(at => check([bytes.subarray(at)], bytes.subarray(0, at))));
        await Promise.all(splits.map(at => check([bytes.subarray(0, at), bytes.subarray(at)])));
    });

    test(`${nameOf(mode)}: changes, drops and adds what the client sends`, async () => {
        const discord = createDiscord(mode);
        const opcode = mode.encoding === "etf" ? 2 : 1;
        const bridge = connect(mode, {
            dispatches: ["READY"],
            sends: [2, 3, 6, 8, 14],
            onSend(frame, link) {
                if (frame.op === 8) return "drop";
                if (frame.op === 14) {
                    link.send({ op: 40, d: { after: true } });
                    return "pass";
                }
                frame.d.status = "invisible";
                return "changed";
            }
        });
        // Discord closes connections that send something before they are signed in.
        bridge.state.link!.send({ op: 41, d: null });
        bridge.state.link!.send({ op: 2, d: { token: "x" } });
        const identify = { op: 2, d: { token: "secret", compress: Boolean(mode.payload) } };
        const resume = { op: 6, d: { token: "secret", session_id: "abc", seq: 5 } };
        for (const frame of [identify, resume]) bridge.clientEnd.write(writeFrame(opcode, encodeCommand(mode, frame), true));
        await until(() => bridge.commands.length === 2);
        await bridge.settle();
        assert.deepEqual(bridge.commands, [identify, resume]);
        assert.deepEqual(bridge.state.commands, [{ op: 6, d: { session_id: "abc" } }]);

        bridge.discordEnd.write(Buffer.concat([await discord.frame(HELLO), await discord.frame(READY)]));
        await bridge.frames(2);
        await until(() => bridge.commands.length === 3);
        const rest = [{ op: 3, d: { status: "online", since: 0 } }, { op: 8, d: {} }, { op: 14, d: { x: 1 } }, { op: 1, d: 1 }];
        const bytes = Buffer.concat(rest.map(frame => writeFrame(opcode, encodeCommand(mode, frame), true)));
        for (const byte of bytes) bridge.clientEnd.write(Buffer.from([byte]));
        await until(() => bridge.commands.length === 7);
        assert.deepEqual(bridge.commands.slice(2), [{ op: 41, d: null }, { op: 3, d: { status: "invisible", since: 0 } }, rest[2], { op: 40, d: { after: true } }, rest[3]]);
        for (const { raw } of createMessageReader()(bridge.sent)) assert.ok(raw[0][1] & 128, "Clients must mask their frames");
    });

    test(`${nameOf(mode)}: a READY of several megabytes`, async () => {
        const discord = createDiscord(mode);
        const guilds = Array.from({ length: 30_000 }, (_, index) => ({
            id: String(10n ** 17n + BigInt(index) * 7919n),
            name: createHash("sha256").update(String(index)).digest("base64"),
            properties: { features: ["COMMUNITY", "NEWS"], owner: null, large: index % 2 === 0, position: index }
        }));
        const ready = event(1, "READY", { guilds });
        assert.ok(discord.encode(ready).length > 4 * 1024 * 1024);
        const after = event(2, "PLAIN", { name: guilds[0].name });
        for (const verdict of ["pass", "changed"] as const) {
            const server = createDiscord(mode);
            const bytes = Buffer.concat([await server.frame(ready), await server.frame(after)]);
            const bridge = connect(mode, {
                dispatches: ["READY"],
                onDispatch(frame) {
                    if (verdict === "changed") frame.d.guilds.pop();
                    return verdict;
                }
            });
            const started = performance.now();
            for (let at = 0; at < bytes.length; at += 16_000) bridge.discordEnd.write(bytes.subarray(at, at + 16_000));
            await until(() => bridge.app.received.length > 0 && bridge.app.frames.length === 2);
            assert.ok(performance.now() - started < 3000);
            assert.deepEqual(bridge.app.frames[1], after);
            assert.deepEqual(bridge.app.frames[0].d.guilds, verdict === "changed" ? guilds.slice(0, -1) : guilds);
        }
    });

    test(`${nameOf(mode)}: the very first message can be changed`, async () => {
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const first = event(1, "EDIT", { content: "a" });
        const second = event(2, "PLAIN", { content: "hello" });
        bridge.discordEnd.write(Buffer.concat([await discord.frame(first), await discord.frame(second)]));
        assert.deepEqual(await bridge.frames(2), [event(1, "EDIT", { content: "changed a" }), second]);
    });
}

function encodeCommand({ encoding }: Mode, frame: Frame) {
    return encoding === "etf" ? encodeEtf(frame) : Buffer.from(JSON.stringify(frame));
}

test("added events wait for sign-in and repeat the last sequence number", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const added = { op: 0, t: "ADDED", d: { x: 1 } };
        bridge.state.link!.dispatch(added);
        bridge.discordEnd.write(await discord.frame(HELLO));
        await bridge.frames(1);
        await bridge.settle();
        assert.equal(bridge.app.frames.length, 1);
        bridge.discordEnd.write(await discord.frame(READY));
        await bridge.frames(3);
        for (let count = 0; count < 3; count++) bridge.state.link!.dispatch(added);
        bridge.discordEnd.write(await discord.frame(EVENTS[2]));
        assert.deepEqual(await bridge.frames(7), [HELLO, READY, ...Array(4).fill({ ...added, s: 1 }), EVENTS[2]]);
    }
});

test("the client sees every sequence number Discord sent, never a lower one", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const names = ["PLAIN", "DROP", "EDIT", "REACT", "DROP", "DROP"];
        for (let s = 1; s <= 60; s++) bridge.discordEnd.write(await discord.frame(event(s, names[s % names.length], { content: "x" })));
        const frames = await bridge.frames(70);
        const numbers = frames.map(({ s }) => s!);
        assert.deepEqual([...new Set(numbers)], Array.from({ length: 60 }, (_, index) => index + 1));
        assert.deepEqual(numbers, numbers.toSorted((a, b) => a - b));
    }
});

test("a dropped event without a sequence number is not sent", async () => {
    const mode: Mode = { encoding: "json" };
    const discord = createDiscord(mode);
    const bridge = connect(mode, editing);
    bridge.discordEnd.write(Buffer.concat([await discord.frame({ op: 0, t: "DROP", s: null, d: {} }), await discord.frame(READY)]));
    assert.deepEqual(await bridge.frames(1), [READY]);
});

test("numbers that JavaScript cannot hold survive a change", async () => {
    const bridge = connect({ encoding: "json" }, editing);
    const text = '{"t":"EDIT","s":1,"op":0,"d":{"content":"a","flags":18446744073709551615,"ids":[-9223372036854775808,1],"n":1.5}}';
    bridge.discordEnd.write(writeFrame(1, Buffer.from(text), false));
    await bridge.frames(1);
    const [message] = createMessageReader()(Buffer.concat(bridge.app.received));
    assert.equal(message.payload.toString(), text.replace('"a"', '"changed a"'));
});

test("reads JSON whose fields come in another order", async () => {
    const bridge = connect({ encoding: "json" }, { ...editing, sends: [3], onSend: () => "drop" });
    bridge.discordEnd.write(writeFrame(1, Buffer.from('{ "d": {"content":"a"}, "op": 0, "s": 4, "t": "EDIT" }'), false));
    assert.deepEqual(await bridge.frames(1), [event(4, "EDIT", { content: "changed a" })]);
    bridge.clientEnd.write(writeFrame(1, Buffer.from('{"d":{},"op":3}'), true));
    bridge.clientEnd.write(writeFrame(1, Buffer.from('{"d":1,"op":1}'), true));
    await until(() => bridge.commands.length === 1);
    assert.deepEqual(bridge.commands, [{ d: 1, op: 1 }]);
});

test("ETF ids and binaries that are not text survive a change", async () => {
    const mode: Mode = { encoding: "etf", compress: "zstd-stream" };
    const discord = createDiscord(mode);
    const bridge = connect(mode, editing);
    const d = { content: "a", id: 2n ** 60n + 1n, raw: Buffer.from("ff00", "hex") };
    bridge.discordEnd.write(await discord.frame(event(1, "EDIT", d)));
    assert.deepEqual(await bridge.frames(1), [event(1, "EDIT", { ...d, content: "changed a" })]);
});

test("ping, pong and close pass between fragments and in both directions", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const whole = createMessageReader()(await discord.frame(event(1, "EDIT", { content: "a" })))[0];
        const half = whole.payload.length >> 1;
        const fragment = (first: number, payload: Buffer) => {
            const frame = writeFrame(0, payload, false);
            frame[0] = first;
            return frame;
        };
        const ping = writeFrame(9, Buffer.from("ping"), false);
        bridge.discordEnd.write(Buffer.concat([fragment(whole.opcode, whole.payload.subarray(0, half)), ping]));
        await until(() => bridge.app.control.length === 1);
        assert.equal(bridge.app.frames.length, 0);
        const pong = writeFrame(10, Buffer.from("ping"), true);
        bridge.clientEnd.write(pong);
        await until(() => bridge.sent.length > 0);
        assert.deepEqual(bridge.sent, pong);

        const close = writeFrame(8, Buffer.from("\x0f\xa9Session timed out", "latin1"), false);
        bridge.discordEnd.write(Buffer.concat([fragment(0x80, whole.payload.subarray(half)), await discord.frame(EVENTS[2]), close]));
        await until(() => bridge.app.control.length === 2);
        assert.deepEqual(await bridge.frames(2), [event(1, "EDIT", { content: "changed a" }), EVENTS[2]]);
        assert.deepEqual(bridge.app.control[1].raw, [close]);
        // Nothing may follow a close frame.
        const size = Buffer.concat(bridge.app.received).length;
        bridge.state.link!.dispatch({ op: 0, t: "ADDED", d: {} });
        await bridge.settle();
        assert.equal(Buffer.concat(bridge.app.received).length, size);

        const reply = writeFrame(8, Buffer.from("\x0f\xa9", "latin1"), true);
        bridge.clientEnd.write(reply);
        await until(() => bridge.sent.length === pong.length + reply.length);
    }
});

test("Discord's last messages and close reason arrive when it closes the connection right after", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const ended = once(bridge.clientEnd, "end");
        bridge.discordEnd.end(Buffer.concat([await discord.frame(READY), await discord.frame(EVENTS[3]), writeFrame(8, Buffer.from([15, 164]), false)]));
        await ended;
        await bridge.settle();
        assert.equal(bridge.app.frames.length, 2);
        assert.equal(bridge.app.control[0].payload.readUInt16BE(), 4004);
        assert.equal(bridge.state.closes, 1);
        bridge.state.link!.send({ op: 1, d: 1 });
        bridge.state.link!.dispatch({ op: 0, t: "ADDED", d: 1 });
    }
});

test("when one side disappears the other is closed and the session ends once", async () => {
    for (const side of ["client", "upstream"] as const) {
        for (const error of [undefined, new Error("ECONNRESET")]) {
            const bridge = connect({ encoding: "json", compress: "zstd-stream" }, editing);
            await setImmediate();
            const other = side === "client" ? bridge.discordEnd : bridge.clientEnd;
            other.resume();
            const ended = once(other, "end");
            bridge[side].destroy(error);
            await ended;
            assert.equal(bridge.state.closes, 1);
        }
    }
});

test("only passes messages on when it does not know the format", async () => {
    const anything = [writeFrame(2, Buffer.from("anything"), false), writeFrame(1, Buffer.from('{"t":"EDIT","s":1,"op":0,"d":{}}'), false)];
    for (const query of ["encoding=proto", "encoding=json&compress=br-stream"]) {
        const bridge = connect({ encoding: "json" }, editing, query);
        assert.equal(bridge.state.link, null);
        bridge.clientEnd.removeAllListeners("data");
        const received: Buffer[] = [];
        bridge.clientEnd.on("data", chunk => received.push(chunk));
        bridge.discordEnd.write(Buffer.concat(anything));
        await until(() => Buffer.concat(received).length === Buffer.concat(anything).length);
        assert.deepEqual(Buffer.concat(received), Buffer.concat(anything));
    }
    // The address promised a compressed stream, but something else came.
    for (const compress of ["zlib-stream", "zstd-stream"]) {
        const bridge = connect({ encoding: "json" }, editing, `encoding=json&compress=${compress}`);
        bridge.clientEnd.removeAllListeners("data");
        const received: Buffer[] = [];
        bridge.clientEnd.on("data", chunk => received.push(chunk));
        const bytes = Buffer.concat([writeFrame(2, Buffer.from("not compressed\0\0\xff\xff", "latin1"), false), ...anything]);
        bridge.discordEnd.write(bytes);
        await until(() => Buffer.concat(received).length === bytes.length);
        assert.deepEqual(Buffer.concat(received), bytes);
        assert.equal(bridge.state.closes, 1);
    }
});

test("closes the connection when a stream breaks after it was changed", async () => {
    for (const compress of ["zlib-stream", "zstd-stream"] as const) {
        const mode: Mode = { encoding: "json", compress };
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const ended = once(bridge.clientEnd, "end");
        bridge.discordEnd.write(await discord.frame(event(1, "EDIT", { content: "a" })));
        await bridge.frames(1);
        bridge.discordEnd.write(writeFrame(2, Buffer.from("\xff\xff\xff\xff\xff\xff\0\0\xff\xff", "latin1"), false));
        await ended;
        assert.equal(bridge.app.frames.length, 1);
    }
});

test("a zlib-stream message in several WebSocket messages", async () => {
    const mode: Mode = { encoding: "json", compress: "zlib-stream" };
    for (const [t, content] of [["PLAIN", "a"], ["EDIT", "changed a"]]) {
        const bridge = connect(mode, editing);
        const [{ payload }] = createMessageReader()(await createDiscord(mode).frame(event(1, t, { content: "a" })));
        const bytes = Buffer.concat([0, 1, 2, 3].map(part => writeFrame(2, payload.subarray(part * 10, part === 3 ? undefined : part * 10 + 10), false)));
        const inflater = zlib.createInflate();
        const text: Buffer[] = [];
        inflater.on("data", part => text.push(part));
        bridge.clientEnd.removeAllListeners("data");
        const read = createMessageReader();
        bridge.clientEnd.on("data", chunk => read(chunk).forEach(message => inflater.write(message.payload)));
        bridge.discordEnd.write(bytes);
        await until(() => Buffer.concat(text).toString().endsWith("}}"));
        assert.deepEqual(JSON.parse(Buffer.concat(text).toString()), event(1, t, { content }));
    }
});

test("added blocks fit the window of the zstd frame Discord began", async () => {
    for (const windowLog of [10, 14, 17, 21]) {
        const mode: Mode = { encoding: "json", compress: "zstd-stream", windowLog };
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const big = createHash("sha256").update("big").digest("hex").repeat(5000);
        bridge.discordEnd.write(Buffer.concat([await discord.frame(HELLO), await discord.frame(event(1, "EDIT", { content: big }))]));
        assert.deepEqual(await bridge.frames(2), [HELLO, event(1, "EDIT", { content: "changed " + big })]);
    }
});

test("runs plugins of the real hub, which never sees the token", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const logs: string[] = [];
        const hub = createHub({
            plugins: [{
                name: "Shout", description: "", authors: [], dispatches: ["PLAIN"], sends: [3],
                onDispatch(frame, context) {
                    frame.d.content = frame.d.content.toUpperCase();
                    context.dispatch("ADDED", { selfId: context.selfId });
                    context.send(40, { x: 1 });
                    context.send(8, { x: 1 });
                },
                onSend: () => false
            }],
            read: () => ({ Shout: { enabled: true } }),
            notify() { },
            log: text => logs.push(text)
        });
        const seen: unknown[] = [];
        const bridge = connect(mode, {}, undefined, {}, {
            ...hub,
            open(link) {
                const session = hub.open(link);
                return { ...session, onSend: frame => (seen.push(frame), session.onSend(frame)) };
            }
        });
        const opcode = mode.encoding === "etf" ? 2 : 1;
        const commands = [{ op: 2, d: { token: "secret" } }, { op: 6, d: { token: "secret", session_id: "abc", seq: 1 } }];
        for (const frame of [...commands, { op: 3, d: {} }]) bridge.clientEnd.write(writeFrame(opcode, encodeCommand(mode, frame), true));
        bridge.discordEnd.write(Buffer.concat([await discord.frame(READY), await discord.frame(EVENTS[2])]));
        assert.deepEqual(await bridge.frames(3), [
            READY, event(2, "PLAIN", { content: "مرحبا HELLO HELLO HELLO" }), event(2, "ADDED", { selfId: "1" })
        ]);
        await until(() => bridge.commands.length === 3);
        assert.deepEqual(bridge.commands, [...commands, { op: 8, d: { x: 1 } }]);
        assert.deepEqual(logs, ["Shout may not send gateway message 40"]);
        assert.ok(!JSON.stringify(seen).includes("secret"));
        hub.close();
    }
});

test("plugins change the presence in Identify, which keeps everything else", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const bridge = connect(mode, {
            onSend(frame) {
                if (frame.op !== 2) return "pass";
                frame.d.presence.activities = [];
                return "changed";
            }
        });
        const opcode = mode.encoding === "etf" ? 2 : 1;
        const identify = { op: 2, d: { token: "secret", presence: { status: "online", since: 0, activities: [{ name: "x" }] }, properties: { os: "Windows" } } };
        const presence = { op: 3, d: { status: "online" } };
        for (const frame of [identify, presence]) bridge.clientEnd.write(writeFrame(opcode, encodeCommand(mode, frame), true));
        await until(() => bridge.commands.length === 2);
        assert.deepEqual(bridge.commands, [{ op: 2, d: { ...identify.d, presence: { ...identify.d.presence, activities: [] } } }, presence]);
        assert.deepEqual(bridge.state.commands, [{ op: 2, d: { presence: identify.d.presence } }, presence], "a presence is always told, as a plugin that is switched on later needs it");

        // Discord took the session away. It closes the connection when anything comes before the next sign-in is done
        bridge.discordEnd.write(Buffer.concat([await discord.frame(READY), await discord.frame({ t: null, s: null, op: 9, d: false } as any)]));
        await bridge.frames(2);
        bridge.clientEnd.write(writeFrame(opcode, encodeCommand(mode, { op: 2, d: { token: "secret" } }), true));
        await until(() => bridge.commands.length === 3);
        bridge.state.link!.send({ op: 41, d: null });
        await bridge.settle();
        assert.equal(bridge.commands.length, 3);
        bridge.discordEnd.write(await discord.frame(READY));
        await until(() => bridge.commands.length === 4);
    }
});

test("a slow client holds Discord back instead of filling the memory", async () => {
    const bridge = connect({ encoding: "json" });
    bridge.clientEnd.pause();
    const frame = writeFrame(1, Buffer.from(JSON.stringify(event(1, "PLAIN", { big: "x".repeat(60_000) }))), false);
    for (let count = 0; count < 200; count++) bridge.discordEnd.write(frame);
    await sleep(100);
    const left = bridge.discordEnd.writableLength;
    assert.ok(left > 190 * frame.length, `Only ${left} bytes were left`);
    bridge.clientEnd.resume();
    assert.equal((await bridge.frames(200)).length, 200);
});

test("adds no noticeable delay", async () => {
    for (const mode of MODES) {
        const discord = createDiscord(mode);
        const bridge = connect(mode, editing);
        const times: number[] = [];
        for (let s = 1; s <= 100; s++) {
            const bytes = await discord.frame(event(s, s % 2 ? "EDIT" : "PLAIN", { content: "hello" }));
            const started = performance.now();
            const arrived = new Promise(resolve => bridge.clientEnd.once("data", resolve));
            bridge.discordEnd.write(bytes);
            await arrived;
            times.push(performance.now() - started);
        }
        const median = times.sort((a, b) => a - b)[50];
        assert.ok(median < 5, `${nameOf(mode)} took ${median} ms`);
    }
});

test("works with Node's own WebSocket client over a real connection", async () => {
    const mode: Mode = { encoding: "json", compress: "zstd-stream" };
    const discord = createDiscord(mode);
    const [discordEnd, upstream] = duplexPair();
    const sent: Message[] = [];
    const read = createMessageReader();
    discordEnd.on("data", chunk => sent.push(...read(chunk)));
    let link: Link;
    const hub = {
        open(opened: Link) {
            link = opened;
            return {
                wantsDispatch: () => true,
                wantsSend: () => true,
                onDispatch: (frame: Frame) => editing.onDispatch!(frame, link),
                onSend: () => "pass",
                close() { }
            };
        }
    } as unknown as Hub;
    const server = createServer().listen(0, "127.0.0.1");
    server.on("upgrade", (req, client: Duplex, clientHead) => {
        const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
        client.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        bridgeGateway({ client, upstream, clientHead, upstreamHead: Buffer.alloc(0), url: new URL(req.url!, "wss://gateway.discord.gg"), hub });
    });
    await once(server, "listening");
    const socket = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/?v=9&encoding=json&compress=zstd-stream`);
    socket.binaryType = "arraybuffer";
    const inflater = zlib.createZstdDecompress();
    let text = "";
    inflater.on("data", part => text += part);
    socket.addEventListener("message", ({ data }) => inflater.write(Buffer.from(data)));
    const closed = new Promise<CloseEvent>(resolve => socket.addEventListener("close", resolve));
    await new Promise(resolve => socket.addEventListener("open", resolve));

    socket.send('{"op":1,"d":null}');
    await until(() => sent.length === 1);
    assert.equal(sent[0].payload.toString(), '{"op":1,"d":null}');
    const big = event(4, "PLAIN", { big: "0123456789".repeat(30_000) });
    for (const frame of [HELLO, event(3, "EDIT", { content: "a" }), big]) discordEnd.write(await discord.frame(frame));
    const expected = [HELLO, event(3, "EDIT", { content: "changed a" }), big].map(frame => JSON.stringify(frame)).join("");
    await until(() => text.length >= expected.length);
    assert.equal(text, expected);

    // Clients wait for the server to end the connection.
    discordEnd.end(writeFrame(8, Buffer.concat([Buffer.from([15, 169]), Buffer.from("Session timed out")]), false));
    const { code, reason } = await closed;
    assert.deepEqual([code, reason], [4009, "Session timed out"]);
    server.close();
});

test("a message that unpacks to a huge one is passed on unread", { timeout: 10_000 }, async () => {
    for (const compress of ["zlib-stream", "zstd-stream"] as const) {
        const [clientEnd, client] = duplexPair();
        const [discordEnd, upstream] = duplexPair();
        let closes = 0;
        const session: Session = { wantsDispatch: () => assert.fail("read"), wantsSend: () => false, onDispatch: () => "pass", onSend: () => "pass", belongsTo() { }, call() { }, close: () => void closes++ };
        bridgeGateway({ client, upstream, clientHead: Buffer.alloc(0), upstreamHead: Buffer.alloc(0), url: new URL(`wss://gateway.discord.gg/?encoding=json&compress=${compress}`), hub: { open: () => session } as unknown as Hub });
        const huge = Buffer.alloc(300 * 1024 * 1024, " ");
        const packed = compress === "zlib-stream" ? zlib.deflateSync(huge, { level: 1, finishFlush: zlib.constants.Z_SYNC_FLUSH }) : zlib.zstdCompressSync(huge);
        const frame = writeFrame(2, packed, false);
        discordEnd.write(frame);
        const parts: Buffer[] = [];
        for await (const part of clientEnd) {
            parts.push(part);
            if (Buffer.concat(parts).length >= frame.length) break;
        }
        assert.ok(Buffer.concat(parts).equals(frame));
        assert.equal(closes, 1);
        discordEnd.destroy();
    }
});
