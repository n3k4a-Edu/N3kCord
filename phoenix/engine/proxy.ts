/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import net, { type AddressInfo, type Socket } from "node:net";
import { type Duplex, pipeline, Readable } from "node:stream";
import tls from "node:tls";
import zlib from "node:zlib";

import type { Authority } from "./authority.ts";
import { bridgeGateway } from "./gateway.ts";
import { type Caller, type Hub, ownerOf } from "./hub.ts";
import type { RestRequest, RestResponse } from "./types.ts";

/** Where the client last used the API and how it introduced itself. This holds the account token, so it stays in memory. */
interface Client { host: string; prefix: string; headers: string[]; }
interface Ask { method: string; path: string; headers: string[]; body: Buffer | Readable | null; signal: AbortSignal; upgrade?: boolean; }
/** `socket` and `head` are there when the server switched protocols. */
interface Answer { response: IncomingMessage; socket?: Socket; head?: Buffer; }

const DECRYPTED = /^(?:(?:[\w-]+\.)?discord\.com|(?!.*remote-auth)[\w-]+\.discord\.gg)$/;
const API = /^(\/api(?:\/v\d+)?)(\/[^?]*)(?:\?(.*))?$/;
export const PROXY_USER = "n3kcord";
const MAX_HEADERS = 64 * 1024;
/** Far more than Discord's JSON. Without a limit, one request could take all memory. */
const MAX_BODY = 32 * 1024 * 1024;

/** Headers that describe the body as it was sent, and are wrong once it changed. */
const BODY_HEADERS = /^(?:content-(?:length|encoding|md5)|transfer-encoding|trailer|etag|digest)$/i;
/** Headers that belong to one request of the client and not to a plugin's own requests. */
const REQUEST_HEADERS = /^(?:content-.*|if-.*|x-captcha-.*|x-context-properties|x-discord-mfa.*|x-audit-log-reason|transfer-encoding|trailer|te|connection|keep-alive|upgrade|expect|range)$/i;

const DECODERS: Record<string, (raw: Buffer, options: { maxOutputLength: number; }) => Buffer> = {
    gzip: zlib.gunzipSync,
    deflate: zlib.inflateSync,
    br: zlib.brotliDecompressSync,
    zstd: zlib.zstdDecompressSync
};

/** Removes headers from a flat list of names and values. */
const without = (headers: string[], names: RegExp) => headers.filter((_, i) => !names.test(headers[i - i % 2]));

const hasBody = (headers: IncomingHttpHeaders) => headers["transfer-encoding"] !== undefined || Number(headers["content-length"]) > 0;
const isJson = (headers: IncomingHttpHeaders) => /^application\/(?:[\w.-]+\+)?json\b/i.test(headers["content-type"] ?? "");

/** No body is null. Returns undefined if it is not JSON or cannot be decompressed. */
function decode(raw: Buffer | null, headers: IncomingHttpHeaders): { value: any; } | undefined {
    if (!raw?.length) return { value: null };
    try {
        const encoding = headers["content-encoding"]?.toLowerCase() ?? "identity";
        return { value: JSON.parse((encoding === "identity" ? raw : DECODERS[encoding](raw, { maxOutputLength: MAX_BODY })).toString()) };
    } catch {
        return undefined;
    }
}
/** Reads a whole body. One that is too big to keep comes back as a stream of everything in it. */
async function hold(body: Readable): Promise<Buffer | Readable> {
    const parts: Buffer[] = [];
    let size = 0;
    const iterator: AsyncIterator<Buffer> = body[Symbol.asyncIterator]();
    for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
        parts.push(next.value);
        size += next.value.length;
        if (size > MAX_BODY) {
            return Readable.from((async function* () {
                yield* parts.splice(0);
                yield* { [Symbol.asyncIterator]: () => iterator };
            })());
        }
    }
    return Buffer.concat(parts);
}
const encode = (body: unknown) => body == null ? null : Buffer.from(JSON.stringify(body));

/** Ends a response with a body that was not sent by the server like this. */
function finish(res: ServerResponse, status: number, headers: string[], body: unknown) {
    const payload = status === 204 || status === 304 ? null : encode(body) ?? Buffer.alloc(0);
    res.writeHead(status, payload ? [...headers, "Content-Length", String(payload.length)] : headers);
    res.end(payload);
}

/** Copies both ways until both sides are done. */
function join(a: Socket, b: Socket) {
    for (const [from, to] of [[a, b], [b, a]]) {
        from.pipe(to);
        from.on("error", () => to.destroy());
        from.on("close", () => to.destroySoon());
    }
}

const head = (response: IncomingMessage, headers: string[]) => {
    let text = `HTTP/1.1 ${response.statusCode} ${response.statusMessage}\r\n`;
    for (let i = 0; i < headers.length; i += 2) text += `${headers[i]}: ${headers[i + 1]}\r\n`;
    return Buffer.from(text + "\r\n", "latin1");
};

/**
 * Starts the HTTP CONNECT proxy that Phoenix is sent through, on a free port of 127.0.0.1. Discord's API and gateway
 * are decrypted and shown to the plugins, everything else is passed on as it is.
 *
 * `connect` replaces the connection to a server in tests. For hosts that are decrypted it has to return a TLS socket.
 */
export function startProxy({ authority, hub, connect }: { authority: Pick<Authority, "contextFor">; hub: Hub; connect?: (host: string, port: number) => Socket; }): Promise<{ port: number; password: string; close(): void; }> {
    // Only Phoenix knows it, so other programs and other people on this computer cannot use the port
    const password = randomBytes(24).toString("hex"), expected = Buffer.from(`Basic ${Buffer.from(`${PROXY_USER}:${password}`).toString("base64")}`);
    const isPhoenix = (header = "") => {
        const given = Buffer.from(header);
        return given.length === expected.length && timingSafeEqual(given, expected);
    };
    const sockets = new Set<Duplex>();
    const hosts = new WeakMap<Duplex, string>();
    /** Ends when the last request of a connection went to Discord, so that the next one does not overtake it while a plugin works on it. */
    const turns = new WeakMap<Duplex, Promise<void>>();
    let client: Client | null = null;

    const agent = new https.Agent({ keepAlive: true, timeout: 30_000, rejectUnauthorized: true, ALPNProtocols: ["http/1.1"] });
    if (connect) agent.createConnection = options => connect(options.host!, Number(options.port));

    function track(socket: Duplex) {
        sockets.add(socket);
        socket.on("error", () => { });
        socket.once("close", () => sockets.delete(socket));
    }

    const ask = (host: string, options: Ask) => new Promise<Answer>((resolve, reject) => {
        const { method, path, headers, body, signal, upgrade } = options;
        const out = https.request({ agent, host, port: 443, method, path, headers, signal, maxHeaderSize: MAX_HEADERS });
        let answered = false;
        const answer = (response: IncomingMessage, socket?: Socket, head?: Buffer) => {
            answered = true;
            resolve({ response, socket, head });
        };
        out.once("response", response => answer(response));
        if (upgrade) out.once("upgrade", answer);
        out.on("error", (error: NodeJS.ErrnoException) => {
            // The server may close an idle connection in the moment it is used again
            const stale = !answered && out.reusedSocket && (error.code === "ECONNRESET" || error.code === "EPIPE");
            if (stale && !body && (method === "GET" || method === "HEAD")) resolve(ask(host, options));
            else reject(error);
        });
        if (!body || Buffer.isBuffer(body)) out.end(body);
        else body.on("error", () => out.destroy()).pipe(out);
    });

    const callAs = (find: () => Client | null): Caller => async (method, route, body) => {
        const from = find();
        if (!from) throw new Error("The client has not used the API yet");
        const payload = encode(body);
        const headers = without(from.headers, REQUEST_HEADERS);
        if (payload) headers.push("Content-Type", "application/json");
        if (payload || !["GET", "HEAD"].includes(method)) headers.push("Content-Length", String(payload?.length ?? 0));
        const { response } = await ask(from.host, { method, path: from.prefix + route, headers, body: payload, signal: AbortSignal.timeout(30_000) });
        const raw = await hold(response);
        if (!Buffer.isBuffer(raw)) {
            raw.destroy();
            throw new Error("The answer is too big");
        }
        return { status: response.statusCode!, body: decode(raw, response.headers)?.value ?? null, headers: response.headers };
    };

    async function relay(req: IncomingMessage, res: ServerResponse) {
        const before = turns.get(req.socket), { promise, resolve } = Promise.withResolvers<void>();
        turns.set(req.socket, promise);
        try {
            await relayInTurn(req, res, before, resolve);
        } finally {
            resolve();
        }
    }

    async function relayInTurn(req: IncomingMessage, res: ServerResponse, before: Promise<void> | undefined, sent: () => void) {
        const host = hosts.get(req.socket)!;
        const method = req.method!;
        const gone = new AbortController();
        res.once("close", () => { if (!res.writableFinished) gone.abort(); });

        let path = req.url!;
        let headers = req.rawHeaders;
        let body: Buffer | Readable | null = hasBody(req.headers) ? req : null;
        if (body) {
            // After an early answer Node no longer says when a client leaves in the middle of its body
            const { socket } = req;
            const leave = () => gone.abort();
            socket.once("close", leave);
            req.once("close", () => socket.off("close", leave));
        }
        const [, prefix, route, search = ""] = API.exec(path) ?? [];

        const own = prefix && req.headers.authorization ? { host, prefix, headers } : null;
        if (own) client = own;
        const owner = req.headers.authorization ? ownerOf(req.headers.authorization) : null;
        const call = callAs(() => own ?? client);

        // Anything but JSON, like an upload, is of no use to plugins
        if (prefix && hub.wantsRequest(method, route, owner) && (!body || isJson(req.headers))) {
            body = body && await hold(req);
            const decoded = body instanceof Readable ? undefined : decode(body, req.headers);
            if (decoded) {
                const request: RestRequest = { method, route, query: new URLSearchParams(search), body: decoded.value };
                const query = String(request.query);
                const result = await hub.request(request, call, owner);
                if (result === "drop") return finish(res, 204, [], null);
                if (typeof result === "object") return finish(res, result.status, ["Content-Type", "application/json"], result.body);
                if (result === "changed") {
                    const newQuery = String(request.query);
                    path = prefix + request.route + (newQuery === query ? path.slice(prefix.length + route.length) : newQuery && `?${newQuery}`);
                    body = encode(request.body);
                    headers = without(headers, BODY_HEADERS);
                    if (body) headers.push("Content-Length", String(body.length));
                    if (body && !req.headers["content-type"]) headers.push("Content-Type", "application/json");
                }
            }
        }
        // Without this Node would announce a chunked body
        if (!body && method !== "GET" && method !== "HEAD" && !headers.some((name, i) => i % 2 === 0 && name.toLowerCase() === "content-length")) {
            headers = [...headers, "Content-Length", "0"];
        }

        await before;
        const asked = ask(host, { method, path, headers, body, signal: gone.signal });
        sent();
        const { response } = await asked;
        let answer: Readable = response;
        const status = response.statusCode!;
        res.statusMessage = response.statusMessage!;
        // Other ones are about one route, like a slow mode
        if (status === 429 && prefix && (response.headers["x-ratelimit-global"] || !isJson(response.headers))) {
            // Without JSON it is not from Discord's API but from what protects it
            hub.pause(Math.max(Number(response.headers["retry-after"]) || 0, isJson(response.headers) ? 60 : 3600) * 1000, "Discord asked the client to wait");
        }

        const empty = status === 204 || response.headers["content-length"] === "0";
        // A 304 and the answer to HEAD have no body, but are about one that the client has or could get
        if (prefix && method !== "HEAD" && status !== 304 && (empty || isJson(response.headers)) && hub.wantsResponse(method, route, owner)) {
            const raw = await hold(response);
            const decoded = Buffer.isBuffer(raw) ? decode(raw, response.headers) : undefined;
            if (decoded) {
                const reply: RestResponse = { method, route, query: new URLSearchParams(search), status, body: decoded.value };
                if (await hub.response(reply, call, owner) === "changed") {
                    if (reply.status !== status) res.statusMessage = http.STATUS_CODES[reply.status] ?? "";
                    const changed = without(response.rawHeaders, BODY_HEADERS);
                    if (reply.body != null && !response.headers["content-type"]) changed.push("Content-Type", "application/json");
                    return finish(res, reply.status, changed, reply.body);
                }
            }
            if (Buffer.isBuffer(raw)) {
                res.writeHead(status, response.rawHeaders);
                res.end(raw);
                return;
            }
            answer = raw;
        }
        res.writeHead(status, response.rawHeaders);
        res.flushHeaders();
        // Destroys the client's connection if the server's breaks, so that a cut body never looks complete
        pipeline(answer, res, () => { });
    }

    async function upgrade(req: IncomingMessage, socket: Socket, clientHead: Buffer) {
        track(socket);
        const host = hosts.get(socket)!;
        // Its body would not be sent, and the server would take the next request on that connection for it
        if (hasBody(req.headers)) return socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        const isGateway = host.endsWith(".discord.gg");
        const url = new URL(req.url!, `wss://${host}`);
        // The bridge reads WebSocket messages and Discord compresses them in its own way, so permessage-deflate is not offered
        const headers = isGateway ? without(req.rawHeaders, /^sec-websocket-extensions$/i) : req.rawHeaders;

        const gone = new AbortController();
        const leave = () => gone.abort();
        socket.once("close", leave);
        const { response, socket: upstream, head: upstreamHead = Buffer.alloc(0) } = await ask(host, { method: req.method!, path: req.url!, headers, body: null, signal: gone.signal, upgrade: true });
        socket.off("close", leave);

        if (!upstream) {
            // Node already took the chunks apart, so the end of the connection marks the end of the body
            socket.write(head(response, [...without(response.rawHeaders, /^(?:transfer-encoding|connection|keep-alive)$/i), "Connection", "close"]));
            pipeline(response, socket, () => { });
            return;
        }
        track(upstream);
        for (const side of [socket, upstream]) side.setTimeout(0).setNoDelay(true);
        socket.write(head(response, response.rawHeaders));

        if (!isGateway) {
            socket.write(upstreamHead);
            upstream.write(clientHead);
            return join(socket, upstream);
        }
        bridgeGateway({ client: socket, upstream, clientHead, upstreamHead, url, hub });
    }

    // Reads the decrypted connections. They stay open for as long as the client and Discord want
    const inner = http.createServer({ keepAliveTimeout: 0, headersTimeout: 0, requestTimeout: 0, maxHeaderSize: MAX_HEADERS }, (req, res) => {
        res.sendDate = false;
        // Without an answer from Discord the client sees a lost connection, as it would without the proxy
        relay(req, res).catch(() => req.socket.destroy());
    });
    inner.on("upgrade", (req, socket, clientHead) => {
        upgrade(req, socket as Socket, clientHead).catch(() => socket.destroy());
    });

    const server = http.createServer((_req, res) => {
        res.writeHead(405, { Connection: "close" }).end();
    });
    server.on("connection", track);
    server.on("connect", (req, duplex, clientHead) => {
        const socket = duplex as Socket;
        if (!isPhoenix(req.headers["proxy-authorization"])) return socket.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\n\r\n");
        const [, host, port] = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url!.toLowerCase()) ?? [];
        if (!host || Number(port) > 65535) return socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");

        socket.setNoDelay(true);
        if (clientHead.length) socket.unshift(clientHead);
        if (port === "443" && DECRYPTED.test(host)) {
            const secureContext = authority.contextFor(host);
            socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            const secure = new tls.TLSSocket(socket, { isServer: true, secureContext, ALPNProtocols: ["http/1.1"] });
            hosts.set(secure, host);
            inner.emit("connection", secure);
            return;
        }

        const upstream = connect ? connect(host, Number(port)) : net.connect({ host, port: Number(port), allowHalfOpen: true, noDelay: true });
        track(upstream);
        const refuse = () => socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
        const leave = () => upstream.destroy();
        upstream.once("error", refuse);
        socket.once("close", leave);
        upstream.once("connect", () => {
            upstream.off("error", refuse);
            socket.off("close", leave);
            socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            join(socket, upstream);
        });
    });

    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve({
            port: (server.address() as AddressInfo).port,
            password,
            close() {
                server.close();
                agent.destroy();
                for (const socket of sockets) socket.destroy();
            }
        }));
    });
}
