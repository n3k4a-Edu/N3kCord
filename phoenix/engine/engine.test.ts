/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import net, { type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { buffer } from "node:stream/consumers";
import { after, describe, test, type TestContext } from "node:test";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";
import zlib from "node:zlib";

import { plugins } from "../plugins/index.ts";
import { windows } from "../plugins/shared/keys.ts";
import { browser } from "../plugins/shared/pages.ts";
import { system } from "../plugins/shared/system.ts";
import { createChain } from "./authority.ts";
import { decodeEtf, encodeEtf, withBigintIds, withStringIds } from "./etf.ts";
import type { Stored } from "./hub.ts";
import { startEngine } from "./index.ts";
import { NO_LIMITS } from "./testing.ts";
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

/** Keeps plugins from doing anything on this computer or asking anyone but the simulated Discord. Returns whom they asked. */
function isolate({ mock }: TestContext) {
    const hosts = new Set<string>();
    mock.method(globalThis, "fetch", async (address: string | URL) => {
        const { host } = new URL(address);
        hosts.add(host);
        // The rules of ClearURLs
        if (host === "raw.githubusercontent.com") return Response.json({ providers: { test: { urlPattern: ".", rules: ["utm_source"] } } });
        return new Response(null, { status: 503 });
    });
    mock.method(globalThis, "WebSocket", function () {
        const socket = new EventTarget();
        setTimeout(() => socket.dispatchEvent(new Event("close")));
        return socket;
    } as any);
    mock.method(windows, "run", () => ({ say() { }, stop() { } }));
    mock.method(browser, "open", () => { });
    mock.method(system, "copy", async () => { });
    mock.method(system, "download", async (_: string, name: string) => name);
    return hosts;
}

test("the list of plugins is complete, without doubles, and MessageLogger sees messages last", () => {
    const names = plugins.map(({ name }) => name);
    assert.equal(new Set(names).size, names.length);
    const commands = plugins.flatMap(plugin => plugin.commands?.map(({ name }) => `${name} of ${plugin.name}`) ?? []);
    const shared = commands.filter(command => commands.some(other => other !== command && other.split(" ")[0] === command.split(" ")[0]));
    assert.deepEqual(shared, ["download of DirectFileDownload", "download of VoiceDownload"], "two plugins have the same command");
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
        isolate(t);
        const all: PhoenixPlugin<any>[] = [spy, ...plugins];
        const stored: Stored = Object.fromEntries(all.map(({ name }) => [name, { enabled: true }]));
        stored.CustomRPC.appName = "My game";
        const logs: string[] = [];
        const notifications: string[] = [];
        const engine = await startEngine({
            // BetterSessions remembers when it looked last
            dir, data: mkdtempSync(join(dir, "data-")), plugins: all, read: () => stored,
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
        assert.deepEqual(discord.requests.slice(1).map(({ call, authorization }) => [call, authorization]), [["GET /api/v9/auth/sessions", TOKEN], [`GET /api/v9${HISTORY}?limit=50`, TOKEN], [`GET /api/v9${FRIEND}`, TOKEN]]);

        // A dropped event, a changed one and added ones
        const message = (number: number, content: string, from = author) => ({ id: id(number), channel_id: id(10), author: from, content, attachments: [], embeds: [], mentions: [] });
        await discord.event("MESSAGE_CREATE", message(101, "you should not see this", { id: id(66), username: "blocked" }));
        await discord.event("MESSAGE_CREATE", message(102, CODE));
        await discord.event("MESSAGE_CREATE", message(103, "second"));
        await discord.event("MESSAGE_DELETE_BULK", { ids: [id(101), id(102), id(103)], channel_id: id(10) });
        await discord.event("TYPING_START", { channel_id: id(10), user_id: id(2) });
        await discord.event("CHANNEL_PINS_UPDATE", { channel_id: id(10) });
        await until(() => client.frames.length === 10, "the events");
        const text = "-# (deleted)";
        assert.deepEqual(client.frames.slice(2).map(({ op, t, s, d }) => [op, t, s, d.content ?? d.ids]), [
            [0, "N3KCORD_DROPPED", 2, undefined],
            [0, "MESSAGE_CREATE", 3, CHANGED_CODE],
            [0, "MESSAGE_CREATE", 4, "second"],
            [0, "MESSAGE_DELETE_BULK", 5, [id(101)]],
            [0, "MESSAGE_UPDATE", 5, `${CHANGED_CODE}\n${text}`],
            [0, "MESSAGE_UPDATE", 5, `second\n${text}`],
            [0, "N3KCORD_DROPPED", 6, undefined],
            [0, "CHANNEL_PINS_UPDATE", 7, undefined]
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

describe("a session with every plugin on", () => {
    const [ME, ANN, BEN, CAT, EVE] = [1, 2, 3, 4, 5].map(snowflake);
    const [GUILD, RED, CHANNEL, NSFW, VOICE, DM] = [10, 11, 20, 21, 22, 23].map(snowflake);
    const user = (id: string, username: string, global_name: string | null = null) => ({ id, username, global_name, discriminator: "0", avatar: null });
    const ann = () => user(ANN, "ann", "Ann"), ben = () => user(BEN, "ben");
    const image = (name: string) => ({ id: snowflake(name.charCodeAt(0)), filename: name, content_type: "image/png", size: 1000, width: 10, height: 10, flags: 0, url: `https://cdn.discordapp.com/attachments/1/2/${name}`, proxy_url: `https://media.discordapp.net/attachments/1/2/${name}` });
    const message = (number: number, content: string, more: object = {}) => ({
        id: snowflake(number), channel_id: CHANNEL, guild_id: GUILD, type: 0, author: ann(), member: { nick: "Annie", roles: [RED] }, content,
        timestamp: "2025-12-24T10:00:00Z", edited_timestamp: null, flags: 0, mentions: [], mention_roles: [], attachments: [], embeds: [], ...more
    });
    const role = (id: string, name: string, position: number, color = 0) => ({ id, name, position, color, permissions: "1024", icon: null });
    const ready = () => ({
        v: 9, session_id: "abc", user: { ...user(ME, "me", "Me"), email: "me@example.com" }, user_settings_proto: "", sessions: [{ session_id: "abc", status: "online", activities: [], client_info: { client: "desktop" } }],
        guilds: [{
            id: GUILD, properties: { name: "Guild", owner_id: BEN, afk_channel_id: VOICE, icon: null }, member_count: 3, emojis: [{ id: snowflake(90), name: "cat" }], threads: [],
            roles: [role(GUILD, "@everyone", 0), role(RED, "Red", 1, 0xff0000)],
            channels: [{ id: CHANNEL, type: 0, name: "general", position: 0, last_message_id: snowflake(100) }, { id: NSFW, type: 0, name: "nsfw", position: 1, nsfw: true }, { id: VOICE, type: 2, name: "Voice", position: 2 }]
        }],
        private_channels: [{ id: DM, type: 1, recipient_ids: [ANN], last_message_id: null }],
        users: [ann(), ben(), user(CAT, "cat"), user(EVE, "eve")], merged_members: [[{ user_id: ME, nick: null, roles: [], joined_at: "2020-01-01T00:00:00Z" }]],
        relationships: [{ id: ANN, type: 1 }, { id: CAT, type: 3, since: "2025-01-01T00:00:00Z" }, { id: EVE, type: 2 }],
        read_state: { entries: [], partial: false }, user_guild_settings: { entries: [], partial: false }
    });
    const answers = {
        "GET /api/v9/auth/sessions": { user_sessions: [] },
        [`GET /api/v9/channels/${CHANNEL}/messages?limit=50`]: [message(101, "see https://a.example/")],
        [`GET /api/v9/channels/${CHANNEL}/messages?limit=1&around=${snowflake(101)}`]: [message(101, "see https://a.example/", { reactions: [] })],
        [`GET /api/v9/channels/${NSFW}/messages?limit=1&around=${snowflake(102)}`]: [message(102, "x", { channel_id: NSFW, attachments: [image("a.png")] })],
        [`GET /api/v9/guilds/${GUILD}`]: { id: GUILD, name: "Guild", owner_id: BEN, roles: [], features: [] },
        [`GET /api/v9/users/${ANN}/profile`]: { user: ann(), user_profile: { bio: "hi", pronouns: "She/Her" }, connected_accounts: [{ type: "github", name: "ann", verified: true }], mutual_guilds: [] },
        [`POST /api/v9/channels/${CHANNEL}/messages`]: { id: snowflake(300) }
    };

    async function start(t: TestContext, mode: Mode) {
        const hosts = isolate(t), discord = await startDiscord(t, mode, answers);
        const stored: Stored = Object.fromEntries(plugins.map(({ name }) => [name, { enabled: true }]));
        Object.assign(stored.CustomCommands, { commands: "hello = Hello {{name}}, look at https://a.example/?utm_source=x" });
        stored.TextReplace.rules = "Hello => Hi";
        const logs: string[] = [], notifications: string[] = [], items = new Map<string, object>(), data = mkdtempSync(join(dir, "data-"));
        const engine = await startEngine({
            dir, data, plugins, read: () => stored, log: text => logs.push(text),
            // So that every command gets to ask
            limits: NO_LIMITS,
            notify: (title, body) => notifications.push(title, body),
            overlay: {
                show: (plugin, item) => void items.set(`${plugin} ${item.id}`, item),
                hide: (plugin, id) => void items.delete(`${plugin} ${id}`),
                clear: plugin => [...items.keys()].filter(key => key.startsWith(`${plugin} `)).forEach(key => items.delete(key))
            },
            connect: host => tls.connect({ host: "127.0.0.1", port: discord.port, servername: host, ca: discordChain.authority.toString() })
        });
        t.after(() => engine.close());
        const client = createClient(t, mode, engine.proxy, engine.certificate), { frames } = client;
        const form = (d: object) => mode.encoding === "etf" ? withBigintIds(d) : d;
        await client.openGateway();
        await until(() => frames.length === 1, "Hello");
        client.send(2, { token: TOKEN, properties: {}, presence: { status: "online", since: 0, activities: [], afk: false } });

        /** Discord sends an event. Returns what the client got for it, and then what plugins showed by themselves. */
        async function event(name: string, d: object) {
            const from = frames.length;
            await discord.event(name, form(d));
            await discord.event("MARK", {});
            await until(() => frames.slice(from).some(({ t }) => t === "MARK"), name);
            return frames.slice(from).filter(({ t }) => t !== "MARK").map(({ t, d }) => ({ t, d: withStringIds(d) }));
        }
        const post = (content: string, more: object = {}) => client.rest("POST", `/channels/${CHANNEL}/messages`, { content, nonce: "1", ...more }, TOKEN);
        const sent = () => discord.requests.filter(({ call }) => call === `POST /api/v9/channels/${CHANNEL}/messages`).map(({ body }) => body);
        return { hosts, discord, stored, logs, notifications, items, data, engine, client, frames, event, post, sent };
    }

    for (const mode of [{ encoding: "json" }, { encoding: "etf", compress: "zstd-stream" }] as Mode[]) {
        test(`what they change adds up (${mode.encoding})`, async t => {
            const { hosts, stored, logs, items, data, engine, client, frames, event, post, sent } = await start(t, mode);
            const [{ d: seen }] = await event("READY", ready());
            assert.deepEqual([seen.guilds[0].emojis, seen.guilds[0].properties.afk_channel_id], [[], null]);
            await event("READY_SUPPLEMENTAL", { guilds: [{ id: GUILD, voice_states: [{ user_id: BEN, channel_id: VOICE }] }], merged_members: [[]], merged_presences: { friends: [{ user_id: ANN, status: "online", client_status: { mobile: "online" } }], guilds: [[]] } });
            await client.rest("GET", `/channels/${CHANNEL}/messages?limit=50`, null, TOKEN);

            // One message with something for many of them
            const [{ d: shown }] = await event("MESSAGE_CREATE", message(102, CODE, {
                channel_id: NSFW, attachments: [image("a.png"), image("b.png")], type: 19, message_reference: { message_id: snowflake(101), channel_id: CHANNEL }, referenced_message: message(101, "before")
            }));
            assert.equal(shown.member.nick, "ann (Annie) 📱");
            assert.match(shown.referenced_message.content, /^<t:\d+:t> before$/);
            assert.deepEqual(shown.attachments.map(({ filename, flags }: any) => [filename, flags]), [["a.png", 8], ["b.png", 8]], "covered pictures did not become embeds");
            // Hidden and shown again, the pictures are still covered
            const reply = { message_reference: { channel_id: NSFW, message_id: snowflake(102) } }, from = frames.length;
            for (let i = 0; i < 2; i++) await client.rest("POST", `/channels/${NSFW}/messages`, { content: ".hidemedia", nonce: "1", ...reply }, TOKEN);
            await until(() => frames.length === from + 2, "the message without and with its pictures");
            assert.deepEqual(frames.slice(from).map(({ d }) => d.attachments.map(({ flags }: any) => flags)), [[], [8]]);
            const [{ d: gallery }] = await event("MESSAGE_CREATE", message(103, "two", { attachments: [image("a.png"), image("b.png")] }));
            assert.deepEqual([gallery.attachments, gallery.embeds.map(({ url }: any) => url.slice(-5)), gallery.content], [[], ["a.png", "b.png"], "two\n-# `a.png`\n-# `b.png`"]);
            const [{ t: name, d: kept }] = await event("MESSAGE_DELETE", { id: snowflake(103), channel_id: CHANNEL, guild_id: GUILD });
            assert.deepEqual([name, kept.content, kept.member.nick], ["MESSAGE_UPDATE", `${gallery.content}\n-# (deleted)`, "ann (Annie) 📱"]);

            // Someone in voice who owns the server
            const [{ d: owner }] = await event("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [{ user: ben(), nick: null, roles: [] }] });
            assert.equal(owner.members[0].nick, "ben 🔊 👑");
            const { body: { user_profile: { bio } } } = await client.rest("GET", `/users/${ANN}/profile`, null, TOKEN);
            assert.match(bio, /^hi\n/);
            for (const part of ["Mobile", "github"]) assert.match(bio, new RegExp(part, "i"));

            // Who is typing is drawn by one plugin and dropped by another
            const typing = await event("TYPING_START", { channel_id: CHANNEL, guild_id: GUILD, user_id: ANN, member: { user: ann(), nick: null, roles: [RED] } });
            assert.deepEqual(typing.map(({ t, d }) => [t, d.name]), [["N3KCORD_DROPPED", undefined], ["CHANNEL_UPDATE", "general ✏️"]]);
            await until(() => items.has("TypingTweaks typing"), "the line of TypingTweaks");
            assert.deepEqual([...items.keys()].filter(key => !key.startsWith("LoadingQuotes")).sort(), ["MemberCount count", "ServerListIndicators counts", "TypingTweaks typing", "oneko cat"]);

            // A command of the user's own, which TextReplace and ClearURLs change, as a reply that does not ping
            await post(".hello Ann", { message_reference: { channel_id: CHANNEL, message_id: snowflake(101) } });
            const [own] = sent();
            assert.deepEqual([own.content, own.allowed_mentions.replied_user, own.flags], ["Hi Ann, look at https://a.example/", false, 1 << 12]);

            // Switching each of them off and on again
            for (const { name } of plugins) {
                for (const enabled of [false, true]) {
                    stored[name].enabled = enabled;
                    engine.reload();
                }
            }
            for (const { name } of plugins) stored[name].enabled = false;
            engine.reload();
            assert.equal(items.size, 0);
            const plain = message(104, CODE);
            assert.deepEqual((await event("MESSAGE_CREATE", plain)).at(-1), { t: "MESSAGE_CREATE", d: plain });

            assert.deepEqual(logs, []);
            // Pictures of people, and the rules of ClearURLs
            assert.deepEqual([...hosts].filter(host => !["cdn.discordapp.com", "raw.githubusercontent.com"].includes(host)), []);
            const files = readdirSync(data).map(file => readFileSync(join(data, file), "utf8")).join();
            for (const text of ["SECRET", "Hello", "two", "example"]) assert.ok(!files.includes(text), `${text} was stored`);
        });

        test(`no command gets to Discord (${mode.encoding})`, async t => {
            const { discord, logs, event, post, sent } = await start(t, mode);
            await event("READY", ready());
            const declared = new Set(plugins.flatMap(plugin => plugin.commands?.map(({ name }) => name) ?? []));
            for (const name of [...declared, "translate", "petpet", "track", "album", "artist"]) {
                for (const [content, more] of [[`.${name}`, {}], [`.${name}`, { message_reference: { channel_id: CHANNEL, message_id: snowflake(101) } }]] as const) {
                    const { status, body } = await post(content, more);
                    assert.deepEqual([status, body.author?.username === "N3kCord" || body.author?.username === "me", body.flags & 64, body.nonce], [200, true, 64, "1"], content);
                }
                if (declared.has(name)) assert.match((await post(`.${name} --help`)).body.content, new RegExp(`\\.${name}\\b`));
            }
            assert.deepEqual(sent().map(({ content }) => content), []);
            assert.deepEqual(logs.filter(line => !/^ClearURLs/.test(line)), []);
            // The others need more than their name before they change something
            const changes = new Set(discord.requests.map(({ call }) => call).filter(call => !call.startsWith("GET ")));
            assert.deepEqual([...changes], ["POST /api/v9/users/@me/invites", "DELETE /api/v9/users/@me/invites"]);
        });
    }
});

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
