/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import net, { type AddressInfo, type Socket } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { after, mock, test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";
import zlib from "node:zlib";

import { createChain, loadAuthority } from "./authority.ts";
import { type Caller, createHub, type Hub, ownerOf, type Session } from "./hub.ts";
import { PROXY_USER, startProxy } from "./proxy.ts";
import type { PhoenixPlugin, RestReply } from "./types.ts";

const dir = mkdtempSync(join(tmpdir(), "n3kcord-proxy-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const authority = loadAuthority(dir);
const trusted = `-----BEGIN CERTIFICATE-----\n${readFileSync(authority.certificate).toString("base64")}\n-----END CERTIFICATE-----`;
const discordChain = createChain(["discord.com", "*.discord.com", "*.discord.gg"]);

/** Makes `http.request` use a socket that is already open. */
function over(socket: Socket) {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    agent.createConnection = () => socket;
    return agent;
}
const listen = async (server: net.Server) => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return (server.address() as AddressInfo).port;
};

function stubHub(parts: Partial<Hub> = {}): Hub {
    const never = () => { throw new Error("The hub was asked without wanting it"); };
    return { wantsRequest: () => false, wantsResponse: () => false, request: never, response: never, open: never, pause() { }, reload() { }, close() { }, ...parts };
}

const login = (password: string) => `Proxy-Authorization: Basic ${Buffer.from(`${PROXY_USER}:${password}`).toString("base64")}\r\n`;

/** Starts a stand-in for Discord, the proxy, and a client that goes through it. */
async function setup(t: TestContext, hub: Partial<Hub>, handler: (req: IncomingMessage, res: ServerResponse) => void = (_req, res) => { res.end(); }) {
    const discord = https.createServer({ key: discordChain.key, cert: discordChain.server.toString() }, handler);
    const discordPort = await listen(discord);
    const discordSockets: Socket[] = [];
    discord.on("secureConnection", socket => {
        discordSockets.push(socket);
        socket.on("error", () => { });
    });
    // Everything that is not decrypted ends up here
    const other = net.createServer({ allowHalfOpen: true });
    const otherPort = await listen(other);

    const connected: string[] = [];
    const proxy = await startProxy({
        authority,
        hub: stubHub(hub),
        connect(host, port) {
            connected.push(`${host}:${port}`);
            if (host === "refused.example") return net.connect(1, "127.0.0.1");
            return /(^|\.)discord\.(com|gg)$/.test(host) && port === 443 && !host.startsWith("remote-auth")
                ? tls.connect({ host: "127.0.0.1", port: discordPort, servername: host, ca: discordChain.authority.toString() })
                : net.connect({ port: otherPort, host: "127.0.0.1", allowHalfOpen: true });
        }
    });

    /** Opens a tunnel. The answer to CONNECT is `status`. */
    async function open(target: string, allowHalfOpen = false) {
        const socket = net.connect({ port: proxy.port, host: "127.0.0.1", allowHalfOpen });
        socket.on("error", () => { });
        socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${login(proxy.password)}\r\n`);
        const [first] = await once(socket, "data") as [Buffer];
        return { socket, status: Number(first.toString().split(" ")[1]) };
    }
    async function openTls(host: string) {
        const { socket, status } = await open(`${host}:443`);
        assert.equal(status, 200);
        const secure = tls.connect({ socket, servername: host, ca: trusted, ALPNProtocols: ["h2", "http/1.1"] });
        secure.on("error", () => { });
        await once(secure, "secureConnect");
        return secure;
    }

    async function request(options: http.RequestOptions & { body?: Buffer | string; host?: string; socket?: Socket; } = {}) {
        const { body, host = "discord.com", socket = await openTls(host), ...rest } = options;
        const req = http.request({ path: "/api/v9/test", ...rest, agent: over(socket) });
        req.end(body);
        const [res] = await once(req, "response") as [IncomingMessage];
        return res;
    }
    const get = async (options?: Parameters<typeof request>[0]) => {
        const res = await request(options);
        return { status: res.statusCode, message: res.statusMessage, headers: res.headers, rawHeaders: res.rawHeaders, body: await buffer(res) };
    };

    t.after(() => {
        proxy.close();
        other.close();
        discord.close();
        discord.closeAllConnections();
    });
    return { proxy, other, discord, discordSockets, connected, open, openTls, request, get };
}

const json = (res: ServerResponse, value: unknown, encoding?: string, compress = (raw: Buffer) => raw) => {
    const payload = compress(Buffer.from(JSON.stringify(value)));
    res.writeHead(200, ["X-First", "1", "Content-Type", "application/json", ...encoding ? ["Content-Encoding", encoding] : [], "Set-Cookie", "a=1", "Content-Length", String(payload.length), "ETag", "\"x\"", "Set-Cookie", "b=2", "X-Last", "2"]);
    res.end(payload);
    return payload;
};
const ENCODINGS: [string | undefined, ((raw: Buffer) => Buffer)?][] = [
    [undefined], ["gzip", zlib.gzipSync], ["br", zlib.brotliCompressSync], ["zstd", zlib.zstdCompressSync], ["deflate", zlib.deflateSync]
];

test("an empty answer that gets a body from a plugin says that it is JSON", async t => {
    const { get } = await setup(t, {
        wantsResponse: () => true,
        response(res) {
            Object.assign(res, { status: 429, body: { retry_after: 1 } });
            return "changed";
        }
    }, (_req, res) => { res.writeHead(204).end(); });
    const res = await get();
    assert.deepEqual([res.status, res.message, res.headers["content-type"], res.body.toString()], [429, "Too Many Requests", "application/json", '{"retry_after":1}']);
});

test("requests reach the server as they were sent, and answers come back unread", async t => {
    let seen: string[] = [];
    let url = "";
    let sent: Buffer = Buffer.alloc(0);
    const { get, openTls, connected } = await setup(t, {}, (req, res) => {
        seen = req.rawHeaders;
        url = req.url!;
        sent = json(res, { hello: "world" }, "gzip", zlib.gzipSync);
    });
    const socket = await openTls("canary.discord.com");
    assert.equal(socket.alpnProtocol, "http/1.1");
    const headers = ["zeta", "1", "Host", "canary.discord.com", "AUTHORIZATION", "token", "x-Super-Properties", "abc", "accept-encoding", "gzip, br, zstd", "Cookie", "a=1", "alpha", "2", "Connection", "keep-alive"];
    const res = await get({ socket, headers: headers as any, path: "/api/v9/users/%40me?a=1&b=%20&a=2" });
    assert.deepEqual(seen, headers);
    assert.equal(url, "/api/v9/users/%40me?a=1&b=%20&a=2");
    assert.deepEqual(res.body, sent);
    assert.deepEqual(res.rawHeaders.filter((_, i) => i % 2 === 0), ["X-First", "Content-Type", "Content-Encoding", "Set-Cookie", "Content-Length", "ETag", "Set-Cookie", "X-Last", "Date", "Connection", "Keep-Alive"]);
    assert.deepEqual(connected, ["canary.discord.com:443"]);
});

for (const [encoding, compress] of ENCODINGS) {
    test(`a changed answer is sent uncompressed (${encoding ?? "no encoding"})`, async t => {
        const { get } = await setup(t, {
            wantsResponse: (method, route) => `${method} ${route}` === "GET /channels/1/messages",
            response(res) {
                assert.deepEqual([res.method, res.route, res.query.get("limit"), res.status], ["GET", "/channels/1/messages", "50", 200]);
                res.body.push("\u0645\u0631\u062d\u0628\u0627");
                return "changed";
            }
        }, (_req, res) => { json(res, ["one"], encoding, compress); });
        const res = await get({ path: "/api/v9/channels/1/messages?limit=50" });
        assert.deepEqual(JSON.parse(res.body.toString()), ["one", "\u0645\u0631\u062d\u0628\u0627"]);
        assert.equal(res.headers["content-length"], String(res.body.length));
        assert.equal(res.headers["content-encoding"], undefined);
        assert.equal(res.headers.etag, undefined);
        assert.deepEqual(res.headers["set-cookie"], ["a=1", "b=2"]);
        assert.deepEqual(res.rawHeaders.slice(0, 4), ["X-First", "1", "Content-Type", "application/json"]);
    });

    test(`an answer that plugins only read stays byte for byte (${encoding ?? "no encoding"})`, async t => {
        let sent: Buffer = Buffer.alloc(0);
        let read: unknown;
        const { get } = await setup(t, { wantsResponse: () => true, response: res => { read = res.body; return "pass"; } }, (_req, res) => {
            sent = json(res, { a: [1.0, "\u00e9"] }, encoding, compress);
        });
        const res = await get();
        assert.deepEqual(read, { a: [1, "\u00e9"] });
        assert.deepEqual(res.body, sent);
        assert.equal(res.headers["content-encoding"], encoding);
        assert.equal(res.headers.etag, "\"x\"");
    });
}

test("an answer that cannot be read is passed on and not shown to plugins", async t => {
    let answer: [string, string, Buffer];
    const { get } = await setup(t, { wantsResponse: () => true }, (_req, res) => {
        const [type, encoding, body] = answer;
        res.writeHead(200, { "Content-Type": type, "Content-Encoding": encoding, "Content-Length": body.length }).end(body);
    });
    const answers: typeof answer[] = [
        ["application/json", "unknown", Buffer.from("{}")],
        ["application/json", "gzip", Buffer.from("not gzip")],
        ["application/json", "identity", Buffer.from("{\"cut\":")],
        ["text/html", "identity", Buffer.from("<p>")],
        ["image/png", "identity", randomBytes(100)]
    ];
    for (answer of answers) assert.deepEqual((await get()).body, answer[2]);
});

test("a plugin can change, drop and answer requests", async t => {
    const seen: { url: string; headers: http.IncomingHttpHeaders; body: string; }[] = [];
    let result: ReturnType<Hub["request"]> = "pass";
    const { get } = await setup(t, {
        wantsRequest: () => true,
        request(req) {
            if (result === "changed") {
                req.body.content += "!";
                req.route = "/channels/2/messages";
                req.query.set("b", "2");
            }
            return result;
        }
    }, async (req, res) => {
        seen.push({ url: req.url!, headers: req.headers, body: (await buffer(req)).toString() });
        res.end("done");
    });
    const send = () => get({ method: "POST", path: "/api/v9/channels/1/messages?a=%20", body: "{ \"content\": \"hi\" }", headers: { "Content-Type": "application/json" } });

    assert.equal((await send()).body.toString(), "done");
    assert.deepEqual([seen[0].url, seen[0].body], ["/api/v9/channels/1/messages?a=%20", "{ \"content\": \"hi\" }"]);

    result = "changed";
    await send();
    assert.deepEqual([seen[1].url, seen[1].body, seen[1].headers["content-length"]], ["/api/v9/channels/2/messages?a=+&b=2", "{\"content\":\"hi!\"}", "17"]);
    assert.equal(seen[1].headers["transfer-encoding"], undefined);

    result = "drop";
    const dropped = await send();
    assert.deepEqual([dropped.status, dropped.body.length], [204, 0]);

    result = { status: 403, body: { message: "\u00e9" } };
    const answered = await send();
    assert.deepEqual([answered.status, JSON.parse(answered.body.toString()), answered.headers["content-type"]], [403, { message: "\u00e9" }, "application/json"]);
    assert.equal(seen.length, 2);
});

test("a compressed request is decoded for plugins, and one without a body is null", async t => {
    const read: unknown[] = [];
    const seen: IncomingMessage[] = [];
    const { get } = await setup(t, { wantsRequest: () => true, request: req => { read.push(req.body); return "changed"; } }, async (req, res) => {
        seen.push(req);
        res.end(await buffer(req));
    });
    const compressed = zlib.gzipSync("{\"a\":1}");
    const res = await get({ method: "POST", body: compressed, headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" } });
    assert.equal(res.body.toString(), "{\"a\":1}");
    assert.equal(seen[0].headers["content-encoding"], undefined);
    await get({ method: "POST", path: "/api/v9/channels/1/typing" });
    assert.deepEqual(read, [{ a: 1 }, null]);
    assert.deepEqual([seen[1].headers["content-length"], seen[1].headers["transfer-encoding"]], ["0", undefined]);
});

test("uploads are not shown to plugins", async t => {
    const { get } = await setup(t, { wantsRequest: () => true, wantsResponse: () => true }, async (req, res) => { res.end(await buffer(req)); });
    const upload = randomBytes(3_000_000);
    const res = await get({ method: "POST", body: upload, headers: { "Content-Type": "multipart/form-data; boundary=x" } });
    assert.deepEqual(res.body, upload);
});

test("paths outside the API are not shown to plugins", async t => {
    const never = () => assert.fail("asked");
    const { get } = await setup(t, { wantsRequest: never, wantsResponse: never }, (_req, res) => { json(res, {}); });
    for (const path of ["/", "/apiary/v9/x", "/assets/api/v9/x"]) assert.equal((await get({ path })).status, 200);
});

test("bodies are streamed in both directions", { timeout: 5000 }, async t => {
    const { openTls } = await setup(t, {}, (req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        req.on("data", chunk => res.write(chunk));
        req.on("end", () => res.end("end"));
    });
    const socket = await openTls("discord.com");
    const req = http.request({ method: "POST", path: "/api/v9/x", agent: over(socket) });
    // Each piece has to arrive before the next one is sent
    req.write("one");
    const [res] = await once(req, "response") as [IncomingMessage];
    assert.equal(String((await once(res, "data"))[0]), "one");
    req.write("two");
    assert.equal(String((await once(res, "data"))[0]), "two");
    req.end();
    assert.equal(String((await once(res, "data"))[0]), "end");
    await once(res, "end");
});

test("a big download arrives complete", async t => {
    const big = randomBytes(20_000_000);
    const { get } = await setup(t, {}, (_req, res) => { res.end(big); });
    const { body } = await get();
    const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
    assert.equal(hash(body), hash(big));
});

test("204, 304 and HEAD stay without a body", async t => {
    const statuses: number[] = [];
    const { get, openTls } = await setup(t, { wantsResponse: () => true, response: res => { statuses.push(res.status); assert.equal(res.body, null); return "pass"; } }, (req, res) => {
        const status = Number(req.url!.split("/").pop());
        res.writeHead(status, { "Content-Type": "application/json", ETag: "\"1\"", ...status === 200 && { "Content-Length": 1234 } }).end();
    });
    const socket = await openTls("discord.com");
    const agent = over(socket);
    for (const [method, status, length] of [["DELETE", 204], ["GET", 304], ["HEAD", 200, "1234"], ["GET", 304]] as const) {
        const req = http.request({ agent, method, path: `/api/v9/${status}` }).end();
        const [res] = await once(req, "response") as [IncomingMessage];
        assert.deepEqual([res.statusCode, (await buffer(res)).length, res.headers["content-length"], res.headers.etag], [status, 0, length, "\"1\""]);
    }
    assert.deepEqual(statuses, [204]);
    assert.ok(!socket.destroyed);
    await get({ path: "/api/v9/204", method: "DELETE" });
});

test("a plugin can change the status of an answer", async t => {
    const { get } = await setup(t, { wantsResponse: () => true, response: res => { res.status = 200; res.body = { ok: true }; return "changed"; } }, (_req, res) => { res.writeHead(204).end(); });
    const res = await get();
    assert.deepEqual([res.status, res.message, res.body.toString()], [200, "OK", "{\"ok\":true}"]);
});

test("error answers are passed on", async t => {
    const { get } = await setup(t, {}, (req, res) => { res.writeHead(Number(req.url!.split("/").pop()), "Custom Reason", { "Retry-After": "3" }).end("{}"); });
    for (const status of [400, 401, 429, 500, 503]) {
        const res = await get({ path: `/api/v9/${status}` });
        assert.deepEqual([res.status, res.message, res.headers["retry-after"], res.body.toString()], [status, "Custom Reason", "3", "{}"]);
    }
});

test("plugins wait when Discord asks the client itself to wait, but not for a limit of one route", async t => {
    const pauses: number[] = [];
    const answers: Record<string, http.OutgoingHttpHeaders> = {
        route: { "Content-Type": "application/json", "Retry-After": "21600" },
        global: { "Content-Type": "application/json", "Retry-After": "300", "X-RateLimit-Global": "true" },
        short: { "Content-Type": "application/json", "Retry-After": "1", "X-RateLimit-Global": "true" },
        html: { "Content-Type": "text/html", "Retry-After": "10" }
    };
    const { get } = await setup(t, { pause: ms => void pauses.push(ms) }, (req, res) => { res.writeHead(429, answers[req.url!.split("/").pop()!]).end("{}"); });
    for (const name of Object.keys(answers)) assert.equal((await get({ path: `/api/v9/${name}` })).status, 429);
    assert.deepEqual(pauses, [300_000, 60_000, 3_600_000]);
});

test("connections are kept open and used again", async t => {
    const { openTls, discordSockets, connected } = await setup(t, {}, (_req, res) => { json(res, {}); });
    const socket = await openTls("discord.com");
    const agent = over(socket);
    for (let i = 0; i < 5; i++) {
        const [res] = await once(http.request({ agent, path: "/api/v9/x" }).end(), "response") as [IncomingMessage];
        await buffer(res);
        await sleep(1);
    }
    assert.equal(connected.length, 1);
    assert.equal(discordSockets.length, 1);
});

test("a kept connection that the server just closed does not fail the next request", async t => {
    let requests = 0;
    const { get, discordSockets } = await setup(t, {}, (req, res) => {
        // The second request finds a connection that is closed without an answer
        if (++requests === 2) return req.socket.destroy();
        json(res, { requests });
    });
    await get();
    await sleep(5);
    assert.equal(JSON.parse((await get()).body.toString()).requests, 3);
    assert.equal(discordSockets.length, 2);
});

test("a request that may have been carried out is not repeated", async t => {
    let requests = 0;
    const { get } = await setup(t, {}, (req, res) => ++requests === 2 ? req.socket.destroy() : json(res, {}));
    await get();
    await sleep(5);
    await assert.rejects(get({ method: "POST", body: "{}" }));
    assert.equal(requests, 2);
});

test("a server that breaks off is seen by the client as a broken connection", async t => {
    for (const wanted of [false, true]) {
        const { request, get } = await setup(t, { wantsResponse: () => wanted, response: () => "pass" }, (req, res) => {
            if (req.url!.endsWith("/none")) return req.socket.destroy();
            res.writeHead(200, { "Content-Type": "application/json", "Content-Length": 100 });
            res.write("{\"a\":");
            setTimeout(() => req.socket.destroy(), 20);
        });
        await assert.rejects(request({ path: "/api/v9/none" }));
        await assert.rejects(get());
        // Others go on
        const chunked = await setup(t, {}, (_req, res) => { json(res, {}); });
        assert.equal((await chunked.get()).status, 200);
    }
});

test("when the client leaves, its request to the server ends too", { timeout: 5000 }, async t => {
    let arrived!: (req: IncomingMessage) => void;
    const arrival = new Promise<IncomingMessage>(resolve => arrived = resolve);
    const { openTls } = await setup(t, {}, (req, res) => {
        res.write("start");
        arrived(req);
    });
    const socket = await openTls("discord.com");
    http.request({ path: "/api/v9/x", agent: over(socket) }).on("error", () => { }).end();
    const req = await arrival;
    const closed = once(req.socket, "close");
    socket.destroy();
    await closed;
});

test("plugins call the API with the client's own headers", async t => {
    const callers: Caller[] = [];
    const seen: { line: string; headers: http.IncomingHttpHeaders; body: string; }[] = [];
    const { get } = await setup(t, {
        wantsRequest: () => true,
        request: (_req, call) => { callers.push(call); return "pass"; }
    }, async (req, res) => {
        seen.push({ line: `${req.method} ${req.url}`, headers: req.headers, body: (await buffer(req)).toString() });
        if (req.url === "/api/v9/empty") return res.writeHead(204).end();
        json(res, { ok: 1 }, "zstd", zlib.zstdCompressSync);
    });
    await get({ path: "/api/v9/unknown" });
    await assert.rejects(callers[0]("GET", "/x"), /has not used the API/);

    await get({
        host: "ptb.discord.com", method: "PATCH", path: "/api/v9/first", body: "{\"a\":1}",
        headers: { Host: "ptb.discord.com", Authorization: "one", "User-Agent": "Phoenix", "X-Super-Properties": "p", "X-Context-Properties": "c", "X-Captcha-Key": "k", "X-Discord-MFA-Authorization": "m", "If-None-Match": "e", "Content-Type": "application/json" }
    });
    seen.length = 0;
    const { headers: answered, ...reply } = await callers[1]("POST", "/channels/1/messages?x=1", { content: "hi" });
    assert.deepEqual([reply, answered?.["x-last"]], [{ status: 200, body: { ok: 1 } }, "2"]);
    assert.equal(seen[0].line, "POST /api/v9/channels/1/messages?x=1");
    assert.equal(seen[0].body, "{\"content\":\"hi\"}");
    const { host, authorization, "user-agent": agent, "x-super-properties": properties, "content-type": type } = seen[0].headers;
    assert.deepEqual([host, authorization, agent, properties, type], ["ptb.discord.com", "one", "Phoenix", "p", "application/json"]);
    for (const name of ["x-context-properties", "x-captcha-key", "x-discord-mfa-authorization", "if-none-match"]) assert.equal(seen[0].headers[name], undefined, name);

    const { status, body } = await callers[1]("PUT", "/empty");
    assert.deepEqual([status, body], [204, null]);
    assert.equal(seen[1].headers["content-length"], "0");

    // A caller stays with the account it came from. One without an account uses the newest.
    await get({ path: "/api/v9/second", headers: { Authorization: "two" } });
    seen.length = 0;
    await callers[1]("GET", "/x");
    await callers[0]("GET", "/x");
    assert.deepEqual(seen.map(it => it.headers.authorization), ["one", "two"]);
});

test("plugins in the real hub see, change and make requests", { timeout: 5000 }, async t => {
    const replies: RestReply[] = [];
    const logs: string[] = [];
    const plugin: PhoenixPlugin = {
        name: "Test", description: "", authors: [],
        requests: /^POST \/channels\/\d+\/typing$/,
        responses: /^GET \/users\/@me$/,
        start: async context => { replies.push(await context.rest("GET", "/from-plugin")); },
        onRequest: () => false,
        onResponse(res) { res.body.name = "changed"; }
    };
    const hub = createHub({ plugins: [plugin], read: () => ({ Test: { enabled: true } }), notify() { }, log: text => logs.push(text) });
    t.after(hub.close);
    const seen: string[] = [];
    const { get } = await setup(t, hub, (req, res) => {
        seen.push(`${req.method} ${req.url} ${req.headers.authorization}`);
        json(res, { name: "original" }, "br", zlib.brotliCompressSync);
    });
    hub.open({ send() { }, dispatch() { } });
    const headers = { Authorization: "one" };
    assert.deepEqual(JSON.parse((await get({ path: "/api/v9/users/@me", headers })).body.toString()), { name: "changed" });
    assert.equal((await get({ method: "POST", path: "/api/v9/channels/1/typing", headers })).status, 204);
    while (!replies.length) await sleep(5);
    assert.deepEqual(replies, [{ status: 200, body: { name: "original" } }]);
    assert.deepEqual(seen.sort(), ["GET /api/v9/from-plugin one", "GET /api/v9/users/@me one"]);
    assert.deepEqual(logs, []);
});

test("other hosts are tunnelled untouched", async t => {
    const { open, other, connected } = await setup(t, {});
    other.on("connection", socket => socket.on("error", () => { }).pipe(socket));
    const targets = ["example.com:443", "remote-auth-gateway.discord.gg:443", "cdn.discordapp.com:443", "notdiscord.com:443", "discord.com.example.com:443", "discord.com:80", "[::1]:443"];
    for (const target of targets) {
        const { socket, status } = await open(target, true);
        assert.equal(status, 200);
        const data = randomBytes(300_000);
        // The answer comes after the client's side has ended
        socket.end(data);
        assert.deepEqual(await buffer(socket), data, target);
    }
    assert.deepEqual(connected, targets.map(target => target.replace(/[[\]]/g, "")));
});

test("a program without the password gets nothing", async t => {
    const { proxy, connected } = await setup(t, {});
    for (const header of ["", login("wrong"), login("x".repeat(proxy.password.length)), login(proxy.password).replace("Basic", "B\u00e4sic")]) {
        const socket = net.connect(proxy.port, "127.0.0.1");
        socket.write(`CONNECT discord.com:443 HTTP/1.1\r\n${header}\r\n`);
        assert.match((await buffer(socket)).toString(), /^HTTP\/1.1 407 /);
    }
    assert.deepEqual(connected, []);
});

test("data sent together with CONNECT is not lost", async t => {
    const { proxy, other } = await setup(t, {});
    other.on("connection", socket => socket.pipe(socket));
    const socket = net.connect({ port: proxy.port, host: "127.0.0.1", allowHalfOpen: true });
    socket.end(`CONNECT example.com:443 HTTP/1.1\r\n${login(proxy.password)}\r\nearly`);
    assert.equal((await buffer(socket)).toString(), "HTTP/1.1 200 Connection Established\r\n\r\nearly");
});

test("a broken tunnel is closed on the other side", { timeout: 5000 }, async t => {
    const { open, other } = await setup(t, {});
    let accepted = once(other, "connection") as Promise<[Socket]>;
    const first = await open("example.com:443");
    (await accepted)[0].resetAndDestroy();
    await once(first.socket.resume(), "end");

    accepted = once(other, "connection") as Promise<[Socket]>;
    const second = await open("example.com:443");
    const [far] = await accepted;
    second.socket.resetAndDestroy();
    await once(far.resume(), "end");
});

test("requests that the proxy cannot serve get an error", async t => {
    const { open, proxy } = await setup(t, {});
    assert.equal((await open("refused.example:443")).status, 502);
    assert.equal((await open("example.com")).status, 400);
    assert.equal((await open("example.com:99999")).status, 400);
    const [res] = await once(http.get({ port: proxy.port, host: "127.0.0.1", path: "http://example.com/" }), "response") as [IncomingMessage];
    assert.equal(res.statusCode, 405);
});

test("it only listens on this computer", async t => {
    const { proxy } = await setup(t, {});
    const address = Object.values(networkInterfaces()).flat().find(it => it!.family === "IPv4" && !it!.internal)?.address;
    if (!address) return t.skip("no network");
    const socket = net.connect(proxy.port, address);
    await assert.rejects(once(socket, "connect"), { code: "ECONNREFUSED" });
});

test("a server without a real certificate is refused, whatever the environment says", async t => {
    let requests = 0;
    const fake = https.createServer({ key: discordChain.key, cert: discordChain.server.toString() }, (_req, res) => { requests++; res.end(); });
    const port = await listen(fake);
    const refused: string[] = [];
    const { connect } = tls;
    // Only the address is replaced, so this uses the options the proxy uses for Discord
    const spy = mock.method(tls, "connect", ((options: tls.ConnectionOptions, ...rest: []) => {
        if (options.socket) return connect(options, ...rest);
        assert.equal(options.servername, "discord.com");
        return connect({ ...options, host: "127.0.0.1", port }, ...rest).on("error", (error: NodeJS.ErrnoException) => refused.push(error.code!));
    }) as typeof tls.connect);
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    const proxy = await startProxy({ authority, hub: stubHub() });
    t.after(() => {
        delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
        spy.mock.restore();
        proxy.close();
        fake.close();
    });
    const raw = net.connect(proxy.port, "127.0.0.1");
    raw.write(`CONNECT discord.com:443 HTTP/1.1\r\n${login(proxy.password)}\r\n`);
    await once(raw, "data");
    const socket = tls.connect({ socket: raw, servername: "discord.com", ca: trusted, rejectUnauthorized: true });
    await assert.rejects(once(http.get({ path: "/api/v9/x", headers: { Host: "discord.com" }, agent: over(socket) }), "response"));
    assert.equal(refused.length, 1);
    assert.match(refused[0], /UNABLE_TO_(GET_ISSUER_CERT|VERIFY_LEAF)|SELF_SIGNED/);
    assert.equal(requests, 0);
});

/** Reads exactly this many bytes and leaves the rest. */
function read(socket: Socket, size: number) {
    return new Promise<Buffer>(resolve => {
        let all = Buffer.alloc(0);
        const take = (data: Buffer) => {
            all = Buffer.concat([all, data]);
            if (all.length < size) return;
            socket.off("data", take).pause();
            if (all.length > size) socket.unshift(all.subarray(size));
            resolve(all.subarray(0, size));
        };
        socket.on("data", take).resume();
    });
}
const upgradeHead = (host: string, path: string, extra = "") =>
    `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n${extra}\r\n`;
const ACCEPT = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nX-Odd: Yes\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n";

test("gateway connections go to the bridge", { timeout: 5000 }, async t => {
    let opened = 0;
    const session: Session = { wantsDispatch: () => false, wantsSend: () => false, onDispatch: () => "pass", onSend: () => "pass", belongsTo() { }, call() { }, close() { } };
    const { openTls, discord } = await setup(t, { open: () => { opened++; return session; } });
    const fromServer = Buffer.concat([Buffer.from([0x81, 9]), Buffer.from("{\"op\":10}")]);
    // The client's frames are masked, here with zeros
    const fromClient = Buffer.concat([Buffer.from([0x81, 0x88, 0, 0, 0, 0]), Buffer.from("{\"op\":1}")]);
    const accepted = once(discord, "upgrade") as Promise<[IncomingMessage, Socket]>;
    const socket = await openTls("gateway-us-east1-b.discord.gg");
    socket.write(upgradeHead("gateway.discord.gg", "/?encoding=json&v=9", "Sec-WebSocket-Extensions: permessage-deflate\r\n"));
    const [req, far] = await accepted;
    assert.equal(req.url, "/?encoding=json&v=9");
    assert.equal(req.headers["sec-websocket-extensions"], undefined);
    assert.equal(req.headers["sec-websocket-key"], "dGhlIHNhbXBsZSBub25jZQ==");

    // The first frame can come together with the answer
    far.write(Buffer.concat([Buffer.from(ACCEPT), fromServer]));
    assert.equal((await read(socket, ACCEPT.length + fromServer.length)).toString("latin1"), ACCEPT + fromServer.toString("latin1"));
    socket.write(fromClient);
    const frame = await read(far, fromClient.length);
    assert.equal(frame[0], 0x81);
    assert.equal(opened, 1);

    const closed = once(far, "close");
    socket.destroy();
    await closed;
});

test("a refused gateway connection is answered with the server's reason", { timeout: 5000 }, async t => {
    const { get, discord } = await setup(t, {});
    discord.on("upgrade", (_req, socket: Socket) => socket.end("HTTP/1.1 429 Too Many Requests\r\nRetry-After: 5\r\nTransfer-Encoding: chunked\r\n\r\n4\r\nslow\r\n5\r\n down\r\n0\r\n\r\n"));
    const res = await get({ host: "gateway.discord.gg", path: "/?v=9", headers: { Connection: "Upgrade", Upgrade: "websocket" } });
    assert.deepEqual([res.status, res.headers["retry-after"], res.body.toString()], [429, "5", "slow down"]);
});

test("a gateway that breaks off during the handshake closes the client", { timeout: 5000 }, async t => {
    const { openTls, discord } = await setup(t, {});
    discord.on("upgrade", (_req, socket: Socket) => socket.destroy());
    const socket = await openTls("gateway.discord.gg");
    socket.write(upgradeHead("gateway.discord.gg", "/?v=9"));
    await once(socket.resume(), "close");
});

test("WebSockets that are not the gateway are passed on as they are", { timeout: 5000 }, async t => {
    const { openTls, discord } = await setup(t, {});
    const accepted = once(discord, "upgrade") as Promise<[IncomingMessage, Socket, Buffer]>;
    const socket = await openTls("discord.com");
    const extension = "Sec-WebSocket-Extensions: permessage-deflate\r\n";
    socket.write(upgradeHead("discord.com", "/other", extension) + "early");
    const [req, far] = await accepted;
    assert.equal(req.headers["sec-websocket-extensions"], "permessage-deflate");
    far.write(`${ACCEPT}first`);
    assert.equal((await read(socket, ACCEPT.length + 5)).toString(), `${ACCEPT}first`);
    assert.equal((await read(far, 5)).toString(), "early");
    const data = randomBytes(300_000);
    far.end(data);
    assert.deepEqual(await buffer(socket), data);
});

test("closing the proxy closes every connection and the port", { timeout: 5000 }, async t => {
    const { open, openTls, proxy, other } = await setup(t, {}, (_req, res) => { res.write("never ends"); });
    other.on("connection", socket => socket.on("error", () => { }));
    const tunnel = await open("example.com:443");
    const secure = await openTls("discord.com");
    const [res] = await once(http.get({ path: "/", agent: over(secure) }), "response") as [IncomingMessage];
    res.on("error", () => { }).resume();
    const closed = [once(tunnel.socket.resume(), "close"), once(secure, "close")];
    proxy.close();
    await Promise.all(closed);
    await assert.rejects(once(net.connect(proxy.port, "127.0.0.1"), "connect"), { code: "ECONNREFUSED" });
});

/** Sends bytes to Discord's API as another program could, which also ignores what the certificate says. */
const upload = (headers: string, body: string | Buffer = "") => Buffer.concat([Buffer.from(`POST /api/v9/channels/1/messages HTTP/1.1\r\nHost: discord.com\r\n${headers}\r\n`), Buffer.from(body)]);

test("an upgrade with a body cannot swallow the next request of another connection", { timeout: 5000 }, async t => {
    const { openTls, get, discord } = await setup(t, {});
    // A server that answers without waiting for the body, and keeps what each connection got
    const received: string[] = [];
    discord.removeAllListeners("secureConnection");
    discord.on("secureConnection", socket => {
        const index = received.push("") - 1;
        socket.on("error", () => { }).on("data", data => {
            received[index] += data;
            if (String(data).includes(" HTTP/1.1\r\n")) socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 2\r\n\r\n{}");
        });
    });
    for (const [framing, body] of [["Content-Length: 60", "x".repeat(60)], ["Transfer-Encoding: chunked", "1\r\nx\r\n0\r\n\r\n"]]) {
        const other = await openTls("discord.com");
        const answered = Promise.race([once(other, "data"), once(other, "close")]);
        other.write(upload(`Connection: Upgrade\r\nUpgrade: websocket\r\n${framing}\r\n`, body));
        await answered;
        await sleep(5);
        await get({ path: "/api/v9/users/@me", headers: { Authorization: "token of the user" } });
    }
    for (const text of received) assert.ok(!(text.includes("Upgrade") && text.includes("token of the user")), text);
});

test("an upload that breaks off is not left open at the server", { timeout: 5000 }, async t => {
    const { openTls, discordSockets } = await setup(t, {}, (req, res) => {
        req.on("error", () => { });
        res.end("{}");
    });
    const socket = await openTls("discord.com");
    socket.write(upload("Content-Length: 1000\r\n", "cut"));
    await once(socket, "data");
    const closed = new Promise(resolve => discordSockets[0].on("close", resolve));
    socket.destroy();
    await closed;
});

test("a small answer or request that unpacks to a huge one is passed on unread", { timeout: 10_000 }, async t => {
    const bomb = zlib.gzipSync(Buffer.alloc(100_000_000, " "));
    const { get } = await setup(t, { wantsRequest: () => true, wantsResponse: () => true, request: () => "pass" }, async (req, res) => {
        res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip" }).end(req.method === "POST" ? await buffer(req) : bomb);
    });
    // Unpacked it would be text for JSON
    const parse = mock.method(JSON, "parse");
    t.after(() => parse.mock.restore());
    assert.deepEqual((await get()).body, bomb);
    assert.deepEqual((await get({ method: "POST", body: bomb, headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" } })).body, bomb);
    assert.equal(parse.mock.callCount(), 0);
});

test("a body that is too big to keep is streamed, also when it breaks off", { timeout: 10_000 }, async t => {
    let size = 0;
    let arrived!: () => void;
    const arrival = new Promise<void>(resolve => arrived = resolve);
    const { openTls, get, discordSockets } = await setup(t, { wantsRequest: () => true, wantsResponse: () => true, request: () => "pass" }, (req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        if (req.method === "GET") return res.end(big);
        req.on("error", () => { }).on("data", data => { if ((size += data.length) > 34_000_000) arrived(); });
    });
    const big = randomBytes(40_000_000);
    assert.ok((await get()).body.equals(big));

    const socket = await openTls("discord.com");
    socket.write(upload("Content-Type: application/json\r\nContent-Length: 900000000\r\n", big));
    // The server gets it although it never ends
    await arrival;
    const closed = new Promise(resolve => discordSockets.at(-1)!.on("close", resolve));
    socket.destroy();
    await closed;
});

test("another program at the port can neither act as the account nor take its place", { timeout: 5000 }, async t => {
    const seen: string[] = [];
    const contexts: { selfId: string | null; }[] = [];
    const replies: number[] = [];
    const plugin: PhoenixPlugin = {
        name: "Test", description: "", authors: [],
        requests: /^POST \/channels\/\d+\/messages$/, responses: /^GET \/channels\/\d+\/messages$/,
        onRequest(_request, context) {
            contexts.push(context);
            void context.rest("GET", "/private").then(({ status }) => replies.push(status));
            return false;
        },
        onResponse(_response, context) { contexts.push(context); }
    };
    const hub = createHub({ plugins: [plugin], read: () => ({ Test: { enabled: true } }), notify() { }, log: text => assert.fail(text) });
    t.after(hub.close);
    const { get } = await setup(t, hub, (req, res) => {
        seen.push(`${req.url} ${req.headers.authorization}`);
        json(res, []);
    });
    const session = hub.open({ send() { }, dispatch() { } });
    session.belongsTo(ownerOf("the user"));
    session.onDispatch({ op: 0, t: "READY", s: 1, d: { user: { id: "1" }, session_id: "one" } });
    const post = (authorization?: string) => get({ method: "POST", path: "/api/v9/channels/1/messages", headers: authorization ? { Authorization: authorization } : {} });
    await get({ path: "/api/v9/users/@me", headers: { Authorization: "the user" } });

    await post();
    await post("somebody else");
    await get({ path: "/api/v9/channels/1/messages", headers: { Authorization: "somebody else" } });
    await sleep(20);
    assert.deepEqual(contexts.map(context => context.selfId), [null, null, null]);
    assert.ok(!seen.some(line => line.startsWith("/api/v9/private")), seen.join("\n"));

    await post("the user");
    while (!replies.length) await sleep(5);
    assert.equal(contexts.at(-1)!.selfId, "1");
    assert.deepEqual(seen.filter(line => line.startsWith("/api/v9/private")), ["/api/v9/private the user"]);
});

test("a gateway address that makes no sense opens nothing at the server", { timeout: 5000 }, async t => {
    const { openTls, connected } = await setup(t, {});
    const socket = await openTls("gateway.discord.gg");
    socket.write(upgradeHead("gateway.discord.gg", "//"));
    await once(socket.resume(), "close");
    assert.deepEqual(connected, []);
});

test("requests of one connection reach the server in order, also when a plugin takes its time with the first", { timeout: 5000 }, async t => {
    const urls: string[] = [];
    const slow = Promise.withResolvers<"changed">();
    const { openTls } = await setup(t, {
        wantsRequest: (_method, route) => route === "/slow",
        async request(req) {
            await slow.promise;
            req.query.set("late", "1");
            return "changed" as const;
        },
        wantsResponse: (_method, route) => route === "/slow",
        async response(res) {
            await sleep(5);
            res.body = { slow: true };
            return "changed" as const;
        }
    }, (req, res) => {
        urls.push(req.url!);
        json(res, { url: req.url });
    });
    const socket = await openTls("discord.com");
    let received = "";
    socket.on("data", data => received += data);
    for (const route of ["slow", "fast"]) socket.write(`GET /api/v9/${route} HTTP/1.1\r\nHost: discord.com\r\n\r\n`);
    await sleep(50);
    assert.deepEqual(urls, []);
    slow.resolve("changed");
    while (!received.includes("/fast")) await sleep(5);
    assert.deepEqual(urls, ["/api/v9/slow?late=1", "/api/v9/fast"]);
    assert.ok(received.indexOf("{\"slow\":true}") < received.indexOf("/fast") && received.includes("{\"slow\":true}"));
});
