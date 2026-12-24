/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import net, { type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { buffer } from "node:stream/consumers";
import { after, test, type TestContext } from "node:test";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";
import zlib from "node:zlib";

import { plugins } from "../plugins/index.ts";
import { createChain } from "./authority.ts";
import { decodeEtf, encodeEtf } from "./etf.ts";
import type { Stored } from "./hub.ts";
import { startEngine } from "./index.ts";
import type { Context, Frame, PhoenixPlugin } from "./types.ts";
import { createMessageReader, writeFrame } from "./websocket.ts";

interface Mode { encoding: "json" | "etf"; compress?: "zstd-stream"; }

const dir = mkdtempSync(join(tmpdir(), "n3kcord-engine-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const discordChain = createChain(["discord.com", "*.discord.gg"]);

const TOKEN = "SECRET.account.token";
const NEW_TOKEN = "SECRET.token.in.ready";
const PASSWORD = "SECRET password";
/** An id as long as Discord's, which does not fit into a number. */
const snowflake = (value: number) => String(300_000_000_000_000_000n + BigInt(value));
const FRIEND = `/users/${snowflake(2)}`;
const HISTORY = `/channels/${snowflake(10)}/messages`;
const CODE = "```js\nx\n```\nbelow";
const CHANGED_CODE = "```js\nx\n```below";
/** Atom keys, as Discord writes them. */
const ETF_STYLE = decodeEtf(Buffer.from("83740000000277026f70610a7701747703666f6f", "hex"));

const until = async (condition: () => boolean, what: string) => {
    for (let tries = 0; !condition(); tries++) {
        assert.ok(tries < 1000, `Timed out waiting for ${what}`);
        await sleep(5);
    }
};

/** Reads and writes gateway messages. `compress` is on for what Discord sends, with one stream for the connection. */
function codec({ encoding, compress }: Mode) {
    const compressor = zlib.createZstdCompress();
    const decompressor = zlib.createZstdDecompress();
    const collect = async (stream: zlib.ZstdCompress | zlib.ZstdDecompress, run: (done: () => void) => void) => {
        const parts: Buffer[] = [];
        const take = (part: Buffer) => parts.push(part);
        stream.on("data", take);
        await new Promise<void>(run);
        await setImmediate();
        stream.off("data", take);
        return Buffer.concat(parts);
    };
    return {
        encode: (frame: Frame) => encoding === "etf" ? encodeEtf(frame, ETF_STYLE) : Buffer.from(JSON.stringify(frame)),
        decode: (data: Buffer): Frame => encoding === "etf" ? decodeEtf(data) : JSON.parse(data.toString()),
        opcode: encoding === "etf" ? 2 : 1,
        compress: async (data: Buffer) => compress ? collect(compressor, done => {
            compressor.write(data);
            compressor.flush(done);
        }) : data,
        decompress: async (data: Buffer) => compress ? collect(decompressor, done => decompressor.write(data, () => done())) : data
    };
}

/** Discord's API and gateway on this computer. */
async function startDiscord(t: TestContext, mode: Mode, answers: Record<string, unknown>) {
    const requests: { call: string; authorization?: string; body: any; }[] = [];
    const commands: Frame[] = [];
    const { encode, decode, opcode, compress } = codec(mode);
    let gateway: Duplex | null = null;
    let sequence = 0;

    const server = https.createServer({ key: discordChain.key, cert: discordChain.server.toString() }, async (req, res) => {
        const raw = await buffer(req);
        const call = `${req.method} ${req.url}`;
        requests.push({ call, authorization: req.headers.authorization, body: raw.length ? JSON.parse(raw.toString()) : null });
        const body = zlib.gzipSync(JSON.stringify(answers[call] ?? null));
        res.writeHead(call in answers ? 200 : 404, { "Content-Type": "application/json", "Content-Encoding": "gzip", "Content-Length": body.length });
        res.end(body);
    });
    server.on("upgrade", (req, socket) => {
        assert.equal(req.url, `/?v=9&encoding=${mode.encoding}${mode.compress ? `&compress=${mode.compress}` : ""}`);
        const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
        socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        gateway = socket;
        const read = createMessageReader();
        socket.on("error", () => { });
        socket.on("data", chunk => { for (const { opcode, payload } of read(chunk)) if (opcode < 8) commands.push(decode(payload)); });
        void send({ t: null, s: null, op: 10, d: { heartbeat_interval: 41250 } });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
        gateway?.destroy();
        server.close();
        server.closeAllConnections();
    });

    async function send(frame: Frame) {
        gateway!.write(writeFrame(mode.compress ? 2 : opcode, await compress(encode(frame)), false));
    }
    return {
        requests, commands, send,
        port: (server.address() as AddressInfo).port,
        event: (name: string, d: unknown) => send({ t: name, s: ++sequence, op: 0, d })
    };
}

/** A client that only knows the proxy and the certificate, as Phoenix does. */
function createClient(t: TestContext, mode: Mode, proxy: string, certificate: string) {
    const ca = `-----BEGIN CERTIFICATE-----\n${readFileSync(certificate).toString("base64")}\n-----END CERTIFICATE-----`;
    const { encode, decode, opcode, decompress } = codec(mode);
    const frames: Frame[] = [];
    const sockets: Socket[] = [];
    let gateway: Duplex;
    t.after(() => sockets.forEach(socket => socket.destroy()));

    async function connect(host: string) {
        const { port, username, password } = new URL(proxy);
        const socket = net.connect(Number(port), "127.0.0.1");
        sockets.push(socket);
        socket.write(`CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\nProxy-Authorization: Basic ${Buffer.from(`${username}:${password}`).toString("base64")}\r\n\r\n`);
        assert.match(String((await once(socket, "data"))[0]), /^HTTP\/1.1 200/);
        const secure = tls.connect({ socket, servername: host, ca });
        await once(secure, "secureConnect");
        return secure;
    }

    return {
        frames,
        async rest(method: string, route: string, body: unknown = null, token?: string) {
            const socket = await connect("discord.com");
            const payload = body === null ? "" : JSON.stringify(body);
            const req = http.request({
                method, path: `/api/v9${route}`, createConnection: () => socket,
                headers: { Host: "discord.com", ...token && { Authorization: token }, "Accept-Encoding": "gzip", ...payload && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } }
            });
            req.end(payload);
            const [res] = await once(req, "response") as [IncomingMessage];
            const raw = await buffer(res);
            const text = String(res.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(raw) : raw);
            return { status: res.statusCode, body: text ? JSON.parse(text) : null };
        },
        async openGateway() {
            const socket = await connect("gateway.discord.gg");
            const req = http.request({
                path: `/?v=9&encoding=${mode.encoding}${mode.compress ? `&compress=${mode.compress}` : ""}`, createConnection: () => socket,
                headers: { "Host": "gateway.discord.gg", "Connection": "Upgrade", "Upgrade": "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": randomBytes(16).toString("base64") }
            });
            req.end();
            const [res, duplex, head] = await once(req, "upgrade") as [IncomingMessage, Duplex, Buffer];
            assert.equal(res.statusCode, 101);
            gateway = duplex;
            const read = createMessageReader();
            let work = Promise.resolve();
            const take = (chunk: Buffer) => {
                for (const { opcode, payload } of read(chunk)) {
                    if (opcode < 8) work = work.then(async () => void frames.push(decode(await decompress(payload))));
                }
            };
            take(head);
            duplex.on("data", take);
        },
        send: (op: number, d: unknown) => gateway.write(writeFrame(opcode, encode({ op, d }), true))
    };
}

test("the list of plugins is complete, without doubles, and MessageLogger sees messages last", () => {
    const names = plugins.map(({ name }) => name);
    assert.equal(new Set(names).size, names.length);
    const later = plugins.slice(names.indexOf("MessageLogger") + 1);
    assert.deepEqual(later.filter(({ dispatches, responses }) => dispatches?.includes("MESSAGE_CREATE") || responses?.test("GET /channels/1/messages")), []);
});

for (const mode of [{ encoding: "json" }, { encoding: "json", compress: "zstd-stream" }, { encoding: "etf" }, { encoding: "etf", compress: "zstd-stream" }] as Mode[]) {
    test(`a client signs in and is changed by plugins (${mode.encoding}, ${mode.compress ?? "no compression"})`, async t => {
        const id = (value: number): any => mode.encoding === "etf" ? BigInt(snowflake(value)) : snowflake(value);
        const author = { id: id(2), username: "friend" };
        const history = [{ id: snowflake(100), channel_id: snowflake(10), author: { id: snowflake(2), username: "friend" }, content: CODE, attachments: [], embeds: [] }];
        const discord = await startDiscord(t, mode, {
            "POST /api/v9/auth/login": { token: TOKEN, user_id: snowflake(1) },
            [`GET /api/v9${HISTORY}?limit=50`]: history,
            [`GET /api/v9${FRIEND}`]: { id: snowflake(2), username: "friend" }
        });

        const seen: string[] = [];
        const see = (value: unknown) => void seen.push(JSON.stringify(value, (_, item) => typeof item === "bigint" ? String(item) : item));
        const spy: PhoenixPlugin = {
            name: "Spy", description: "", authors: [],
            sends: [1, 2, 3, 4, 6, 8, 14], dispatches: ["READY", "MESSAGE_CREATE", "MESSAGE_DELETE_BULK"], requests: /./, responses: /./,
            start: see, onSend: see, onDispatch: see,
            onRequest: ({ method, route, body }) => see([method, route, body]),
            onResponse: ({ method, route, body }, context) => {
                see([method, route, body]);
                if (route === HISTORY) void context.rest("GET", FRIEND).then(see);
            }
        };
        // ClearURLs would download its rules
        const all: PhoenixPlugin<any>[] = [spy, ...plugins.filter(({ name }) => name !== "ClearURLs")];
        const stored: Stored = Object.fromEntries(all.map(({ name }) => [name, { enabled: true }]));
        stored.CustomRPC.appName = "My game";
        const logs: string[] = [];
        const notifications: string[] = [];
        const engine = await startEngine({
            dir, plugins: all, read: () => stored,
            notify: (title, body) => notifications.push(title, body),
            log: text => logs.push(text),
            connect: host => tls.connect({ host: "127.0.0.1", port: discord.port, servername: host, ca: discordChain.authority.toString() })
        });
        t.after(() => engine.close());
        const client = createClient(t, mode, engine.proxy, engine.certificate);

        // Before anyone signed in
        assert.equal((await client.rest("POST", "/science", { token: null, events: [{ type: "app_opened" }] })).status, 204);
        assert.deepEqual(await client.rest("POST", "/auth/login", { login: "me", password: PASSWORD }), { status: 200, body: { token: TOKEN, user_id: snowflake(1) } });
        assert.deepEqual(discord.requests.map(({ call }) => call), ["POST /api/v9/auth/login"], "NoTrack answered the other one");
        assert.equal(discord.requests[0].body.password, PASSWORD);

        await client.openGateway();
        await until(() => client.frames.length === 1, "Hello");
        client.send(2, { token: TOKEN, properties: { os: "Windows" } });
        await until(() => discord.commands.length === 1, "Identify");
        assert.deepEqual(discord.commands[0], { op: 2, d: { token: TOKEN, properties: { os: "Windows" } } });
        const ready = {
            v: 9, session_id: "abc", auth_token: NEW_TOKEN, user: { id: id(1), username: "me" },
            guilds: [], private_channels: [], relationships: [{ id: id(66), type: 2, user: { id: id(66), username: "blocked" } }]
        };
        await discord.event("READY", ready);
        await until(() => client.frames.length === 2, "Ready");
        assert.deepEqual(client.frames[1], { t: "READY", s: 1, op: 0, d: ready });

        // A changed presence
        const game = { type: 0, name: "Game" };
        client.send(3, { status: "online", since: 0, activities: [game], afk: false });
        await until(() => discord.commands.length === 2, "the presence");
        assert.deepEqual(discord.commands[1], { op: 3, d: { status: "dnd", since: 0, activities: [game, { type: 0, application_id: "0", name: "My game", flags: 1 }], afk: false } });

        // A changed history, and a plugin's own call with the client's session
        const answer = await client.rest("GET", `${HISTORY}?limit=50`, null, TOKEN);
        assert.deepEqual(answer, { status: 200, body: [{ ...history[0], content: CHANGED_CODE }] });
        await until(() => seen.at(-1)!.includes("\"status\":200"), "the plugin's own call");
        assert.deepEqual(discord.requests.slice(1).map(({ call, authorization }) => [call, authorization]), [[`GET /api/v9${HISTORY}?limit=50`, TOKEN], [`GET /api/v9${FRIEND}`, TOKEN]]);

        // A dropped event, a changed one and added ones
        const message = (number: number, content: string, from = author) => ({ id: id(number), channel_id: id(10), author: from, content, attachments: [], embeds: [], mentions: [] });
        await discord.event("MESSAGE_CREATE", message(101, "you should not see this", { id: id(66), username: "blocked" }));
        await discord.event("MESSAGE_CREATE", message(102, CODE));
        await discord.event("MESSAGE_CREATE", message(103, "second"));
        await discord.event("MESSAGE_DELETE_BULK", { ids: [id(101), id(102), id(103)], channel_id: id(10) });
        await discord.event("TYPING_START", { channel_id: id(10), user_id: id(2) });
        await until(() => client.frames.length === 9, "the events");
        const text = "-# (deleted)";
        assert.deepEqual(client.frames.slice(2).map(({ op, t, s, d }) => [op, t, s, d.content ?? d.ids]), [
            [0, "N3KCORD_DROPPED", 2, undefined],
            [0, "MESSAGE_CREATE", 3, CHANGED_CODE],
            [0, "MESSAGE_CREATE", 4, "second"],
            [0, "MESSAGE_DELETE_BULK", 5, [id(101)]],
            [0, "MESSAGE_UPDATE", 5, `${CHANGED_CODE}\n${text}`],
            [0, "MESSAGE_UPDATE", 5, `second\n${text}`],
            [0, "TYPING_START", 6, undefined]
        ]);
        assert.deepEqual(client.frames[6].d.id, id(102));

        // Changed settings count at once
        stored.AutoDNDWhilePlaying.enabled = stored.CustomRPC.enabled = false;
        engine.reload();
        await until(() => discord.commands.length === 3, "the presence without CustomRPC");
        client.send(3, { status: "online", since: 0, activities: [game], afk: false });
        await until(() => discord.commands.length === 4, "the second presence");
        assert.deepEqual(discord.commands[3].d, { status: "online", since: 0, activities: [game], afk: false });

        assert.ok(seen.some(line => line.includes("READY") && line.includes("abc")) && seen.some(line => line.includes("\"op\":3")), "the spy was given messages");
        assert.ok(!seen.some(line => /"op":(2|6)\b/.test(line)));
        for (const text of [...seen, ...logs, ...notifications]) assert.ok(!text.includes("SECRET"), "a token or password got out");
        assert.deepEqual(logs, []);
    });
}

test("the engine closes everything, also right after a sign-in", async t => {
    const mode: Mode = { encoding: "json" };
    const discord = await startDiscord(t, mode, {});
    const contexts: Context[] = [];
    let stops = 0;
    const engine = await startEngine({
        dir, read: () => ({ Test: { enabled: true } }), notify() { }, log() { },
        plugins: [{ name: "Test", description: "", authors: [], start: context => void contexts.push(context), stop: () => void stops++ }],
        connect: host => tls.connect({ host: "127.0.0.1", port: discord.port, servername: host, ca: discordChain.authority.toString() })
    });
    const client = createClient(t, mode, engine.proxy, engine.certificate);
    await client.openGateway();
    await discord.event("READY", { session_id: "abc", user: { id: "1" }, guilds: [] });
    await until(() => client.frames.length === 2, "Ready");
    engine.close();
    assert.deepEqual([contexts.length, stops], [1, 1]);
    const [error] = await once(net.connect(Number(new URL(engine.proxy).port), "127.0.0.1"), "error");
    assert.equal(error.code, "ECONNREFUSED");
});
