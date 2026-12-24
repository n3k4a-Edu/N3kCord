/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import dgram from "node:dgram";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { deflateSync } from "node:zlib";

import { NOW, runPlugin, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin, Setting } from "../engine/types.ts";
import { plugins } from "./index.ts";
import petpet, { createGif } from "./petpet.ts";
import { lookups } from "./shared/lookups.ts";
import { browser, closePages, showPage } from "./shared/pages.ts";
import { system, toFileName } from "./shared/system.ts";
import validReply from "./validReply.ts";
import validUser from "./validUser.ts";
import xsOverlay from "./xsOverlay.ts";

const ECOSYSTEM = resolve("ecosystem");
const id = (n: number) => String(100_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), GUILD = id(10), DM = id(11), GROUP = id(12), RED = id(13), CHANNEL = id(20);

const message = (more: object = {}): any => ({ id: id(200), channel_id: CHANNEL, guild_id: GUILD, type: 0, author: { id: ANN, username: "ann" }, content: "x", ...more });
const mentions = (from: number, count: number) => Array.from({ length: count }, (_, i) => `<@${id(from + i)}>`).join(" ");

type Tester = ReturnType<typeof runPlugin>;
function start(plugin: PhoenixPlugin<any>, settings: Record<string, unknown> = {}, ready: object = {}) {
    const t = runPlugin(plugin, settings);
    t.signIn(ME, { users: [{ id: ANN, username: "ann" }], guilds: [{ id: GUILD, name: "Guild", channels: [{ id: CHANNEL, name: "general", type: 0 }], roles: [] }], ...ready });
    return t;
}
/** The client opens a channel with these messages. */
const open = (t: Tester, messages: object[] = [], channel = CHANNEL) => t.response("GET", `/channels/${channel}/messages`, messages).body;
/** The answer to a request whose address `fetch` would change. */
function ask(origin: string, path: string, host = new URL(origin).host) {
    const { promise, resolve: answer, reject } = Promise.withResolvers<number | undefined>();
    get(origin, { path, headers: { host }, signal: AbortSignal.timeout(2000) }, response => answer(response.resume().statusCode)).on("error", reject);
    return promise;
}
function folder(t: { after(run: () => void): void; }) {
    const dir = mkdtempSync(join(tmpdir(), "n3kcord-hardening-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

afterEach(() => {
    mock.restoreAll();
    mock.timers.reset();
});

describe("lookups", () => {
    for (const [status, body, seconds] of [[429, { retry_after: 300 }, 300], [429, { retry_after: 1 }, 60], [403, null, 60], [401, null, 60], [500, null, 60]] as const) {
        test(`stop for ${seconds} seconds after ${status} with ${JSON.stringify(body)}`, async () => {
            mock.timers.enable({ apis: ["Date"], now: NOW });
            const asked: string[] = [], context = {} as any;
            const users = lookups<string>(async (key, _context, refused) => {
                asked.push(key);
                return refused({ status, body });
            });
            const find = (...keys: string[]) => Promise.all(keys.map(key => users.find(key, context)));
            assert.deepEqual(await find("a", "b", "c"), [false, false, false]);
            mock.timers.tick(seconds * 1000 - 1);
            await find("a");
            assert.deepEqual(asked, ["a"]);
            mock.timers.tick(1);
            await find("a");
            assert.deepEqual(asked, ["a", "a"]);
        });
    }

    test("ValidUser and ValidReply stop when Discord refuses", async () => {
        const reply = (n: number) => message({ id: id(200 + n), type: 19, message_reference: { channel_id: CHANNEL, message_id: id(300 + n) } });
        for (const [plugin, routeOf, messageOf] of [
            [validUser, (n: number) => `/users/${id(300 + n)}`, (n: number) => message({ id: id(200 + n), content: mentions(300 + n, 1) })],
            [validReply, (n: number) => `/channels/${CHANNEL}/messages?limit=1&around=${id(300 + n)}`, reply]
        ] as const) {
            const t = start(plugin);
            // ValidUser looks nobody up for a live message
            const show = (shown: object) => void (plugin === validUser ? open(t, [shown]) : t.dispatch("MESSAGE_CREATE", shown));
            for (let n = 0; n < 10; n++) t.answers[`GET ${routeOf(n)}`] = 429;
            open(t, [0, 1, 2].map(messageOf));
            await t.pass(59_000);
            show(messageOf(3));
            await t.pass();
            assert.equal(t.calls.length, 1, plugin.name);
            await t.pass(1000);
            show(messageOf(4));
            await t.pass();
            assert.equal(t.calls.length, 2, plugin.name);
        }
    });

    test("ValidUser loads five users for one message, also when they exist", async () => {
        const t = start(validUser);
        for (let n = 0; n < 8; n++) t.answers[`GET /users/${id(300 + n)}`] = { id: id(300 + n), username: `user${n}` };
        open(t, [message({ content: mentions(300, 6), referenced_message: message({ content: mentions(306, 2) }) })]);
        for (let i = 0; i < 5; i++) await t.pass();
        assert.deepEqual(t.calls.map(({ call }) => call), Array.from({ length: 5 }, (_, n) => `GET /users/${id(300 + n)}`));
        assert.deepEqual(t.dispatched.map(({ d }) => d.mentions.length), [5]);
    });

    test("users that the client knows do not count for ValidUser's limit", async () => {
        const users = Array.from({ length: 6 }, (_, n) => ({ id: id(400 + n), username: `friend${n}` }));
        const t = start(validUser, {}, { users });
        open(t, [message({ content: `<@${ME}> ${mentions(400, 6)} ${mentions(300, 1)}` })]);
        await t.pass();
        assert.deepEqual(t.calls.map(({ call }) => call), [`GET /users/${id(300)}`]);
    });

    test("live messages are looked at only in the channels that were opened last", async () => {
        const t = runPlugins([validUser, validReply]);
        t.signIn(ME);
        for (let n = 0; n < 6; n++) open(t, [], id(20 + n));
        // Opened again
        open(t, [], id(21));
        open(t, [], id(26));
        for (const [n, channel] of [20, 21, 22, 23, 24, 25, 26].entries()) t.dispatch("MESSAGE_CREATE", message({ id: id(200 + n), channel_id: id(channel), content: mentions(300 + channel, 1), type: 19, message_reference: { message_id: id(400 + n) } }));
        await t.pass();
        const asked = [[21, 401], [23, 403], [24, 404], [25, 405], [26, 406]].map(([channel, original]) => `GET /channels/${id(channel)}/messages?limit=1&around=${id(original)}`);
        assert.deepEqual(t.calls.map(({ call }) => call), asked, "and ValidUser asks for nobody, as strangers could cause that");
    });
});

describe("downloads", () => {
    const ADDRESS = "https://cdn.discordapp.com/attachments/1/2/a.pdf";

    test("a file of the user's that ends in .part stays", async t => {
        const dir = folder(t), own = join(dir, "a.pdf.part");
        writeFileSync(own, "mine");
        mock.method(globalThis, "fetch", async () => new Response("hello"));
        assert.equal(await system.download(ADDRESS, "a.pdf", dir), "a.pdf");
        assert.deepEqual([readFileSync(own, "utf8"), readFileSync(join(dir, "a.pdf"), "utf8")], ["mine", "hello"]);

        writeFileSync(join(dir, "b.pdf.part"), "mine too");
        mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({ pull: controller => controller.error(new Error("cut off")) })));
        await assert.rejects(system.download(ADDRESS, "b.pdf", dir), /cut off/);
        assert.deepEqual(readdirSync(dir).sort(), ["a.pdf", "a.pdf.part", "b.pdf.part"]);
        assert.equal(readFileSync(join(dir, "b.pdf.part"), "utf8"), "mine too");
    });

    test("names that Windows itself acts on get another ending", async t => {
        const active = ["desktop.ini", "Desktop.INI", "a.lnk", "a.url", "a.SCF", "a.local", "a.library-ms", "a.searchConnector-ms", "a.search-ms", "a.SettingContent-ms", "a.website", "a.pif", "a.lnk. "];
        assert.deepEqual(active.map(toFileName), active.map(name => `${name.replace(". ", "")}.download`));
        const usual = ["my desktop.ini", "a.ini", "url.txt", "a.lnk.zip", "lnk", "a.png"];
        assert.deepEqual(usual.map(toFileName), usual);

        const dir = folder(t);
        mock.method(globalThis, "fetch", async () => new Response("hello"));
        assert.deepEqual([await system.download(ADDRESS, "a.lnk", dir), await system.download(ADDRESS, "a.lnk", dir)], ["a.lnk.download", "a.lnk (1).download"]);
    });
});

describe("local servers answer a request for //", () => {
    test("of a page", async t => {
        const context = { after: () => () => { } } as any;
        let address = "";
        mock.method(browser, "open", (url: string) => { address = url; });
        t.after(() => closePages(context));
        await showPage(context, { title: "Test", body: "", script: "", media: "'none'" });
        const { origin, pathname } = new URL(address);
        assert.deepEqual([await ask(origin, "//"), await ask(origin, "/"), await ask(origin, pathname, "evil.example"), await ask(origin, pathname)], [404, 404, 404, 200]);
    });

    // The app is for Windows
    test("of the manager", { skip: process.platform !== "win32" }, async t => {
        // Its own files and folders, so that nothing of the user's is read or changed
        const dir = folder(t), home = join(dir, "home");
        const env = { VENCORD_FORK_RES: dir, VENCORD_FORK_HOME: home, VENCORD_FORK_DISCORD_ROOT: join(dir, "discord"), VENCORD_FORK_VENCORD_SETTINGS: join(dir, "settings") };
        mkdirSync(join(dir, "manager"));
        writeFileSync(join(dir, "manager/index.html"), "page");
        writeFileSync(join(dir, "catalog.json"), "[]");
        copyFileSync(join(ECOSYSTEM, "product.json"), join(dir, "product.json"));
        const before = { ...process.env };
        Object.assign(process.env, env);
        const { startManager } = await import("../../ecosystem/manager/server.ts").finally(() => { for (const key of Object.keys(env)) if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key]; });
        const manager = await startManager();
        t.after(manager.close);
        const { origin } = new URL(manager.url);
        assert.deepEqual([await ask(origin, "//"), await ask(origin, "//", "evil.example"), await ask(origin, "/")], [404, 403, 200]);
    });
});

describe("petpet", () => {
    /** A PNG of one colour. */
    function toPng(width: number, height: number) {
        const chunk = (name: string, data: Uint8Array) => {
            const length = Buffer.alloc(4);
            length.writeUInt32BE(data.length);
            return Buffer.concat([length, Buffer.from(name), data, Buffer.alloc(4)]);
        };
        const header = Buffer.alloc(13);
        header.writeUInt32BE(width);
        header.writeUInt32BE(height, 4);
        header.set([8, 0], 8);
        return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height))), chunk("IEND", Buffer.alloc(0))]);
    }
    const LINK = "https://cdn.discordapp.com/attachments/1/2/a.png?ex=1";

    /** Sends `.petpet` with a link to a picture. Returns what was loaded, and what only the user sees. */
    async function pet(answer: (url: URL) => Buffer) {
        const loaded: string[] = [];
        mock.method(globalThis, "fetch", async (address: string, { method = "GET" } = {}) => {
            if (method === "PUT") return new Response(null);
            loaded.push(address);
            return new Response(answer(new URL(address)) as BodyInit);
        });
        const t = start(petpet);
        t.answers[`POST /channels/${CHANNEL}/attachments`] = { attachments: [{ id: 0, upload_url: "https://upload.example/1", upload_filename: "abc/file" }] };
        const reply = await t.command(`.petpet ${LINK}`, { channel: CHANNEL });
        return { loaded, reply: reply?.content };
    }

    test("a big linked picture is loaded again in a smaller size", async () => {
        const { loaded, reply } = await pet(({ searchParams }) => toPng(Number(searchParams.get("width") ?? 1920), Number(searchParams.get("height") ?? 1080)));
        const small = "https://media.discordapp.net/attachments/1/2/a.png?ex=1&format=png";
        assert.deepEqual([loaded, reply], [[small, `${small}&width=512&height=288`], undefined]);
        assert.equal((await pet(() => toPng(512, 300))).loaded.length, 1);
    });

    test("a picture that stays too big is refused", async () => {
        assert.match((await pet(() => toPng(4096, 4096))).reply, /could not be read/);
    });

    test("other work goes on between the frames", async () => {
        let turns = 0, isDone = false;
        const gif = createGif({ width: 1, height: 1, data: new Uint8Array(4).fill(255) }, 16, 20).finally(() => { isDone = true; });
        for (; !isDone; turns++) await setImmediate();
        assert.ok((await gif).length);
        assert.ok(turns >= 10, `${turns} turns`);
    });
});

test("XSOverlay finds no formatting in what others wrote", async () => {
    const sent: { title: string; content: string; }[] = [];
    mock.method(dgram, "createSocket", () => ({ on() { }, close() { }, send: (data: string) => sent.push(JSON.parse(data)) }) as any);
    const evil = "<size=900>x</size>", broken = "<\u200bsize=900>x<\u200b/size>";
    const t = start(xsOverlay, { preferUDP: true }, {
        users: [{ id: ANN, username: evil }],
        guilds: [{ id: GUILD, name: evil, default_message_notifications: 0, channels: [{ id: CHANNEL, name: evil, type: 0 }], roles: [{ id: RED, name: evil, color: 0xff0000 }] }],
        private_channels: [{ id: DM, type: 1, recipient_ids: [ANN] }, { id: GROUP, type: 3, name: evil, recipient_ids: [ANN] }]
    });
    const author = { id: ANN, username: evil };
    t.dispatch("MESSAGE_CREATE", message({ author, content: `${evil} <#123456> <@${ANN}> <@&${RED}> <#${CHANNEL}> <a:wave:${id(90)}>`, attachments: [{ filename: evil }] }));
    t.dispatch("MESSAGE_CREATE", message({ author, channel_id: GROUP, guild_id: undefined }));
    t.dispatch("CALL_CREATE", { channel_id: DM, ringing: [ME] });
    await t.pass();
    const colored = (color: string, text: string) => `<b><color=#${color}>${text}${broken}</color></b>`;
    assert.deepEqual(sent.map(({ title, content }) => [title, content]).sort(([a], [b]) => a.length - b.length), [
        [`${broken} is calling you...`, "Incoming call"],
        [`${broken} (${broken})`, "x"],
        [`${broken} (${broken}, #${broken})`, `${broken} <\u200b#123456> ${colored("7289da", "@")} ${colored("ff0000", "@")} ${colored("8a2be2", "#")} :wave: [attachment: ${broken}]`]
    ]);
});

test("the settings page does not show keys", () => {
    const secrets = plugins.flatMap(({ name, settings }) => Object.entries<Setting>(settings ?? {}).filter(([, setting]) => "secret" in setting && setting.secret).map(([key]) => `${name}.${key}`));
    assert.deepEqual(secrets.sort(), ["MusicRichPresence.apiKey", "Translate.deeplApiKey", "Translate.kagiSession"]);

    // The page has no parts that can be imported
    const code = /^function settingInput[^]*?^}/m.exec(readFileSync(join(ECOSYSTEM, "manager/app.js"), "utf8"))![0];
    const el = (_tag: string, props: object, ...children: unknown[]) => ({ ...props, children, addEventListener() { } });
    const settingInput = new Function("el", `return ${code}`)(el);
    const typeOf = (setting: object) => settingInput({}, { type: "string", value: "key", ...setting }).children[0].type;
    assert.deepEqual([typeOf({ secret: true }), typeOf({}), typeOf({ type: "number" })], ["password", "text", "number"]);
});
