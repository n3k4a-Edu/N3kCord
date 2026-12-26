/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { NO_LIMITS, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin } from "../engine/types.ts";
import alwaysExpandRoles from "./alwaysExpandRoles.ts";
import alwaysTrust, { unmaskLinks } from "./alwaysTrust.ts";
import betterGifPicker from "./betterGifPicker.ts";
import betterUploadButton from "./betterUploadButton.ts";
import characterCounter from "./characterCounter.ts";
import clearURLs from "./clearURLs.ts";
import customCommands from "./customCommands.ts";
import gifPaste from "./gifPaste.ts";
import { plugins } from "./index.ts";
import messageClickActions from "./messageClickActions.ts";
import messageLinkEmbeds from "./messageLinkEmbeds.ts";
import messageLogger from "./messageLogger.ts";
import mutedServersActivityBadge from "./mutedServersActivityBadge.ts";
import noReplyMention from "./noReplyMention.ts";
import quickMention from "./quickMention.ts";
import quickReply from "./quickReply.ts";
import { windows } from "./shared/keys.ts";
import { withBigintIds } from "./shared/messages.ts";
import { system } from "./shared/system.ts";
import stickerPaste from "./stickerPaste.ts";
import streamerModeOnStream from "./streamerModeOnStream.ts";
import supportHelper from "./supportHelper.ts";
import translate from "./translate.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), EVE = id(3), GUILD = id(10), OTHER = id(11), CHANNEL = id(20), VOICE = id(21), HIDDEN = id(22), LOUD = id(23);
const MESSAGES = `/channels/${CHANNEL}/messages`, HISTORY = `GET ${MESSAGES}?limit=50`;
const GIF = "https://tenor.com/view/cat-gif-123", OTHER_GIF = "https://media.giphy.com/media/a/giphy.gif";
const EVERYONE = { name: "@everyone", permissions: String(1024 + 65536), position: 0, color: 0 };
const READY = {
    guilds: [
        {
            id: GUILD, properties: { name: "Quiet", owner_id: ANN }, roles: [{ id: GUILD, ...EVERYONE }],
            channels: [{ id: CHANNEL, type: 0, name: "general" }, { id: VOICE, type: 2, name: "Voice" }, { id: HIDDEN, type: 2, name: "Secret", permission_overwrites: [{ id: GUILD, type: 0, allow: "0", deny: "1024" }] }]
        },
        { id: OTHER, properties: { name: "Loud", owner_id: ANN }, channels: [{ id: LOUD, type: 2, name: "Voice" }], roles: [{ id: OTHER, ...EVERYONE }] }
    ],
    merged_members: [[{ user_id: ME, roles: [] }], [{ user_id: ME, roles: [] }]],
    relationships: [{ id: EVE, type: 2, user: { id: EVE, username: "eve" } }],
    user_guild_settings: { entries: [{ guild_id: GUILD, muted: true }, { guild_id: OTHER, muted: false }] }
};
const message = (n: number, author: string, more: object = {}) => ({ id: id(n), channel_id: CHANNEL, type: 0, author: { id: author, username: "x" }, content: "hi", flags: 0, ...more });

/** Runs plugins in the order of the engine. */
function start(some: PhoenixPlugin<any>[], settings = {}, form: <T>(d: T) => T = d => d, limits = NO_LIMITS) {
    const t = runPlugins(plugins.filter(plugin => some.includes(plugin)), settings, limits);
    t.dispatch("READY", form({ v: 9, user: { id: ME, username: "me" }, session_id: "s", ...READY }));
    return t;
}
/** Stands in for the program that reads and presses what is in Phoenix's window. Returns what it was told, and says something. */
function useWindow() {
    const told: string[] = [], program = { told, say: (_line: string) => { }, end: () => { }, stops: 0 };
    mock.method(windows, "run", (_code: string, { onLine, onEnd }: any) => {
        Object.assign(program, { say: onLine, end: onEnd });
        return { say: (line: string) => void told.push(line), stop: () => void program.stops++ };
    });
    return program;
}
const send = (t: ReturnType<typeof start>, body: object, channel = CHANNEL) => t.requestLater("POST", `/channels/${channel}/messages`, { content: "", nonce: "7", ...body });
/** What the user is told instead of sending the message. */
const told = ({ outcome }: Awaited<ReturnType<typeof send>>) => typeof outcome === "object" ? outcome.body.content as string : null;

afterEach(() => mock.restoreAll());

test("QuickReply replies to the last message, or one before it", async () => {
    const t = start([quickReply]);
    t.answers[HISTORY] = [message(59, ME, { type: 7 }), message(58, ANN, { flags: 64 }), message(57, EVE), message(56, ANN), message(55, ME), message(54, ANN)];
    const target = async (content: string) => {
        const { body } = await send(t, { content });
        return [body.message_reference?.message_id, body.content, body.allowed_mentions];
    };
    assert.deepEqual(await target(".reply hello there"), [id(56), "hello there", undefined]);
    assert.deepEqual(await target(".reply ^2 hello"), [id(55), "hello", undefined]);
    assert.deepEqual(await target(".reply 2 apples"), [id(56), "2 apples", undefined]);
    t.set("ignoreBlockedAndIgnored", false);
    t.set("shouldMention", false);
    assert.deepEqual(await target(".reply hello"), [id(57), "hello", { parse: ["users", "roles", "everyone"], replied_user: false }]);
    assert.equal((await send(t, { content: "hello" })).outcome, "pass");
});

test("QuickReply never sends the command itself", async () => {
    const t = start([quickReply]);
    for (const content of [".reply", ".reply --help", ".reply ^2", ".reply ^0 a", ".reply ^100 a", ".reply ^2a"]) assert.match(told(await send(t, { content }))!, /^`\.reply/);
    assert.match(told(await send(t, { content: ".reply ^100 a" }))!, /not sent:\n\^100 a$/);
    assert.match(told(await send(t, { content: ".reply .preview secret" }))!, /another command\. Your message was not sent:\n\.preview secret$/);
    assert.equal(t.calls.length, 0);
    assert.match(told(await send(t, { content: ".reply hello" }))!, /could not be loaded\. Your message was not sent:\nhello/);
    t.answers[HISTORY] = [message(56, ANN)];
    assert.match(told(await send(t, { content: ".reply ^9 hello" }))!, /no such message/);

    const file = await send(t, { content: ".reply", attachments: [{ id: "0" }] });
    assert.deepEqual([file.body.content, file.body.message_reference.message_id], ["", id(56)]);
    const own = await send(t, { content: ".reply hello", message_reference: { message_id: id(3) } });
    assert.deepEqual([own.body.content, own.body.message_reference], ["hello", { message_id: id(3) }]);
});

test("QuickReply shows a long text again in full, and gives up before the engine would send it", async () => {
    const t = start([quickReply]), long = "word ".repeat(390).trim();
    const first = told(await send(t, { content: `.reply ${long}` }))!, rest = t.dispatched.map(({ d }) => d.content).join("");
    assert.equal((first + rest).split("word").length - 1, 390);

    // The second request has to wait for longer than that
    const budget = { gap: 20_000, perMinute: Infinity, perHour: Infinity }, slow = start([quickReply], {}, d => d, { ...NO_LIMITS, asked: budget });
    slow.answers[HISTORY] = [message(56, ANN)];
    assert.equal((await send(slow, { content: ".reply hello" })).body.message_reference.message_id, id(56));
    const waiting = send(slow, { content: ".reply hello" });
    await slow.pass(3000);
    assert.match(told(await waiting)!, /could not be loaded/);
});

test("NoReplyMention also decides for QuickReply", async () => {
    const t = start([quickReply, noReplyMention]);
    t.answers[HISTORY] = [message(56, ANN)];
    assert.equal((await send(t, { content: ".reply hello" })).body.allowed_mentions.replied_user, false);
});

test(".edit changes only the user's own messages", async () => {
    const t = start([quickReply]), edit = (n: number) => `PATCH ${MESSAGES}/${id(n)}`;
    t.answers[HISTORY] = [message(59, ANN), message(58, ME, { flags: 1 << 13 }), message(57, ME), message(56, ME, { type: 19 }), message(55, ME, { type: 7 })];
    t.answers[edit(57)] = t.answers[edit(56)] = {};
    assert.equal((await t.command(".edit new text", { channel: CHANNEL }))!.content, "Your message is changed.");
    assert.deepEqual(t.calls.at(-1), { call: edit(57), body: { content: "new text" } });
    await t.command(".edit ^2 new", { channel: CHANNEL });
    assert.equal(t.calls.at(-1)!.call, edit(56));
    const load = (n: number) => `GET ${MESSAGES}?limit=1&around=${id(n)}`;
    t.answers[load(56)] = [message(56, ME)];
    t.answers[load(59)] = [message(59, ANN)];
    t.answers[load(58)] = [message(58, ME, { flags: 1 << 13 })];
    await t.command(".edit new", { channel: CHANNEL, replyTo: id(56) });
    assert.equal(t.calls.at(-1)!.call, edit(56));
    for (const more of [{ replyTo: id(59) }, { replyTo: id(58) }]) assert.match((await t.command(".edit new", { channel: CHANNEL, ...more }))!.content, /Only your own/);
    assert.match((await t.command(".edit ^3 new", { channel: CHANNEL }))!.content, /no such message/);
    assert.match((await t.command(".edit", { channel: CHANNEL }))!.content, /\.edit/);
    for (const wrong of ["^100 long text", "^2long text"]) assert.match((await t.command(`.edit ${wrong}`, { channel: CHANNEL }))!.content, /not changed:\n.*long text$/);
    assert.equal(t.calls.filter(({ call }) => call.startsWith("PATCH")).length, 3);
    t.answers[edit(57)] = 403;
    assert.match((await t.command(".edit long text", { channel: CHANNEL }))!.content, /refused.*not changed:\nlong text$/);
});

test("QuickMention mentions the author instead of replying", async () => {
    const t = start([quickMention]), at = { message_reference: { message_id: id(56) }, allowed_mentions: { replied_user: false } };
    t.answers[`GET ${MESSAGES}?limit=1&around=${id(56)}`] = [message(56, ANN)];
    const { body } = await send(t, { content: ".mention look at this", ...at });
    assert.deepEqual(body, { content: `<@${ANN}> look at this`, nonce: "7" });
    for (const wrong of [{ content: ".mention", ...at }, { content: ".mention hello" }]) assert.match(told(await send(t, wrong))!, /^Reply to a message/);
    assert.match(told(await send(t, { content: ".mention hello" }))!, /not sent:\nhello$/);
    assert.match(told(await send(t, { content: ".mention .petpet", ...at }))!, /another command/);
    t.answers[`GET ${MESSAGES}?limit=1&around=${id(56)}`] = [message(56, ANN, { webhook_id: "1", application_id: "1" })];
    assert.equal((await send(t, { content: ".mention hello", ...at })).body.content, `<@${ANN}> hello`);
    t.answers[`GET ${MESSAGES}?limit=1&around=${id(56)}`] = [message(56, ANN, { webhook_id: "1" })];
    assert.match(told(await send(t, { content: ".mention hello", ...at }))!, /cannot be mentioned\. Your message was not sent:\nhello/);
});

test("GifPaste copies a picked gif, and sends it when it is picked again", async () => {
    const copied: string[] = [], copy = mock.method(system, "copy", async (text: string) => void copied.push(text));
    const t = start([gifPaste]);
    assert.match(told(await send(t, { content: GIF }))!, /not sent.+copied/);
    assert.equal(told(await send(t, { content: GIF })), null);
    assert.ok(told(await send(t, { content: GIF })), "only once");
    assert.ok(told(await send(t, { content: OTHER_GIF })));
    assert.equal(told(await send(t, { content: `look ${OTHER_GIF}` })), null);
    assert.ok(told(await send(t, { content: OTHER_GIF })), "it was used in a message");
    assert.ok(told(await send(t, { content: OTHER_GIF }, VOICE)), "another channel");
    await t.pass(10 * 60_000);
    assert.ok(told(await send(t, { content: OTHER_GIF })), "long ago");
    assert.deepEqual([copied.length, copied[0]], [6, GIF]);

    for (const body of [{ content: "https://example.com/a.gif" }, { content: "https://nottenor.com/view/a" }, { content: "hello" }, { content: `${GIF} hello` }, { content: GIF, message_reference: { message_id: "1" } }, { content: GIF, attachments: [{}] }])
        assert.equal((await send(t, body)).outcome, "pass");
    copy.mock.mockImplementation(() => new Promise(() => { }));
    const stuck = send(t, { content: OTHER_GIF });
    await t.pass(3000);
    assert.match(told(await stuck)!, /could not be copied/);
    copy.mock.mockImplementation(async () => { throw new Error("no clipboard"); });
    assert.match(told(await send(t, { content: GIF }))!, /could not be copied:\n<https/);
});

test("a command of the user's own that is a gif is sent", async () => {
    const t = start([gifPaste, customCommands], { CustomCommands: { commands: `cat = ${GIF}` } });
    const { body, outcome } = await send(t, { content: ".cat" });
    assert.deepEqual([body.content, outcome], [GIF, "changed"]);
});

test("a sticker goes with a reply of QuickReply, and waits when the message was not sent", async () => {
    const t = start([stickerPaste, quickReply, translate], { Translate: { autoTranslate: true } });
    t.answers[HISTORY] = [message(56, ANN)];
    const service = mock.method(globalThis, "fetch", async () => new Response(null, { status: 500 }));
    await send(t, { sticker_ids: [id(70)] });
    assert.match(told(await send(t, { content: "look" }))!, /not sent:\nlook/);
    service.mock.mockImplementation(async () => Response.json({ translation: "hallo", sourceLanguage: "en" }));
    const { body } = await send(t, { content: ".reply look" });
    assert.deepEqual([body.content, body.message_reference.message_id, body.sticker_ids], ["hallo", id(56), [id(70)]]);
});

test(".edit passes the other plugins, like an edit in the client", async () => {
    const t = start([quickReply, clearURLs]), seen: string[] = [];
    mock.method(clearURLs as Required<PhoenixPlugin>, "onRequest", (request: any) => void seen.push(`${request.method} ${request.route}`));
    t.answers[HISTORY] = [message(57, ME)];
    t.answers[`PATCH ${MESSAGES}/${id(57)}`] = {};
    await t.command(".edit new", { channel: CHANNEL });
    assert.deepEqual(seen, [`PATCH ${MESSAGES}/${id(57)}`]);
});

test("StickerPaste keeps a sticker for the next message", async () => {
    const t = start([stickerPaste, customCommands], { CustomCommands: { commands: "hi = hello" } }), sticker = { sticker_ids: [id(70)] };
    const next = async (body: object) => (await send(t, body)).body.sticker_ids;
    assert.match(told(await send(t, sticker))!, /next message/);
    assert.equal(told(await send(t, { content: ".hi --private" })), "hello");
    assert.equal((await send(t, { content: "x" }, VOICE)).outcome, "pass");
    for (const body of [{ message_reference: { type: 1 } }, { flags: 1 << 13 }, { poll: {} }]) assert.equal(await next(body), undefined);
    assert.deepEqual(await next({ content: "look" }), [id(70)]);
    assert.equal(await next({ content: "look" }), undefined);

    await send(t, sticker);
    assert.deepEqual([told(await send(t, sticker)), await next({ content: "a" })], [null, undefined]);
    await send(t, sticker);
    assert.deepEqual(await next({ content: "a", sticker_ids: [id(70), id(71)] }), [id(70), id(71)]);
    await send(t, sticker);
    assert.deepEqual([(await t.command(".nosticker", { channel: CHANNEL }))!.content, await next({ content: "a" })], ["The sticker is dropped.", undefined]);
    assert.match((await t.command(".nosticker", { channel: CHANNEL }))!.content, /No sticker/);
    await send(t, sticker);
    await t.pass(10 * 60_000);
    assert.equal(await next({ content: "a" }), undefined);
    assert.equal(told(await send(t, { ...sticker, message_reference: { message_id: "1" } })), null);
});

for (const [name, form] of [["JSON", <T>(d: T) => d], ["ETF", <T>(d: T) => withBigintIds(structuredClone(d)) as T]] as const) {
    test(`MutedServersActivityBadge lists muted servers with people in voice (${name})`, async () => {
        const t = start([mutedServersActivityBadge], {}, form), shown = () => t.overlay["MutedServersActivityBadge/servers"]?.text;
        const join = async (user: string, guild: string, channel: string | null) => {
            t.dispatch("VOICE_STATE_UPDATE", form({ user_id: user, guild_id: guild, channel_id: channel, session_id: "a" }));
            await t.pass(500);
        };
        await join(ANN, OTHER, LOUD);
        assert.equal(shown(), undefined);
        await join(EVE, GUILD, HIDDEN);
        assert.equal(shown(), undefined, "not a channel that the user cannot see");
        await join(EVE, GUILD, VOICE);
        assert.equal(shown(), "In voice in muted servers\nQuiet: 1");
        t.dispatch("USER_GUILD_SETTINGS_UPDATE", form({ guild_id: OTHER, muted: true }));
        await t.pass(500);
        assert.equal(shown(), "In voice in muted servers\nLoud: 1\nQuiet: 1");
        t.dispatch("USER_GUILD_SETTINGS_UPDATE", form({ guild_id: OTHER, muted: false }));
        await join(EVE, GUILD, null);
        assert.equal(shown(), undefined);
    });
}

test("AlwaysTrust shows where links lead, and leaves code and own messages alone", () => {
    const t = start([alwaysTrust, messageLogger]), show = (content: string, author = ANN) => t.dispatch("MESSAGE_CREATE", message(60, author, { content })).d.content;
    assert.equal(show("see [this](https://a.example/x_(y)) and [that](<http://b.example> \"title\")"), "see this (<https://a.example/x_(y)>) and that (<http://b.example>)");
    assert.equal(show("[https://a.example](https://a.example)"), "<https://a.example>");
    assert.equal(show("[https://good.example](https://evil.example)"), "https://good.example (<https://evil.example>)");
    for (const same of ["`[a](https://a.example)`", "```\n[a](https://a.example)\n```", "\\[a](https://a.example)", "\\`a\\`", "[a](discord://x)", "https://a.example [a] (b)"]) assert.equal(show(same), same);
    assert.equal(show("[a](https://a.example)", ME), "[a](https://a.example)");
    for (const [content, shown] of [["[[a]](https://b.example)", "[a] (<https://b.example>)"], ["\\\\[a](https://b.example)", "\\\\a (<https://b.example>)"], ["wow![a](HTTPS://b.example)", "wow!a (<HTTPS://b.example>)"], ["\\` [a]( https://b.example ) \\`", "\\` a (<https://b.example>) \\`"], ["[# Big](https://b.example)", "\\# Big (<https://b.example>)"], ["[1. One](https://b.example)", "1\\. One (<https://b.example>)"]]) assert.equal(show(content), shown);
    // Not an edit for MessageLogger
    const update = message(60, ANN, { content: "[a](https://a.example)" });
    t.dispatch("MESSAGE_CREATE", update);
    assert.equal(t.dispatch("MESSAGE_UPDATE", update).d.content, "a (<https://a.example>)");
    const long = `[${"[".repeat(20_000)}](https://a.example`;
    const started = performance.now();
    unmaskLinks(long);
    assert.ok(performance.now() - started < 500);
});

test("a masked link to a message still gets its preview with AlwaysTrust", async () => {
    const t = start([alwaysTrust, messageLinkEmbeds]), link = `https://discord.com/channels/${GUILD}/${CHANNEL}/${id(90)}`;
    t.answers[`GET ${MESSAGES}?limit=1&around=${id(90)}`] = [message(90, ANN, { content: "the linked one", timestamp: new Date().toISOString() })];
    t.response("GET", MESSAGES, []);
    t.dispatch("MESSAGE_CREATE", message(61, ANN, { content: `[this](${link})`, attachments: [], embeds: [] }));
    await t.pass(1000);
    const again = t.dispatched.find(({ t: name }) => name === "MESSAGE_UPDATE")?.d;
    assert.match(JSON.stringify(again?.embeds), /the linked one/);
    assert.equal(again.content, `this (<${link}>)`);
});

test("CharacterCounter shows the number that Windows tells, and hides it", () => {
    let say = (_line: string) => { }, end = () => { }, isStopped = false;
    mock.method(windows, "run", (_code: string, { onLine, onEnd }: any) => { say = onLine; end = onEnd; return { say() { }, stop() { isStopped = true; } }; });
    const t = start([characterCounter]), shown = () => t.overlay["CharacterCounter/counter"]?.text;
    const counts = [0, 12, 1200, 1700, 1999, 2100].map(n => { say(`count\t${n}`); return shown(); });
    assert.deepEqual(counts, [undefined, "12/2000", "🟡 1200/2000", "🟠 1700/2000", "🔴 1999/2000", "🔴 2100/2000"]);
    t.set("colorEffects", false);
    assert.equal(shown(), "2100/2000");
    say("count\t-1");
    assert.equal(shown(), undefined);
    say("count\t5");
    end();
    assert.equal(shown(), undefined, "nothing old stays when the helper ends");
    t.set("enabled", false);
    assert.ok(!isStopped, "it had ended by itself");
    t.set("enabled", true);
    t.set("enabled", false);
    assert.ok(isStopped);
});

test("the plugins for Phoenix's window share one program, which only does what they need", () => {
    const program = useWindow(), t = start([betterGifPicker, betterUploadButton, messageClickActions], { BetterGifPicker: { favorites: "المفضلة\t\n x" } });
    const needs = () => program.told.findLast(line => line.startsWith("on"))!.split("\t").slice(1).sort();
    assert.deepEqual(needs(), ["clicks", "gifs", "upload"]);
    assert.ok(program.told.includes("gifs\tالمفضلة   x") && program.told.includes("upload\tUpload a File"), program.told.join());
    t.set("enabled", false, "BetterGifPicker");
    assert.deepEqual(needs(), ["clicks", "upload"]);
    t.set("enabled", false, "BetterUploadButton");
    assert.equal(program.stops, 0);
    t.set("enabled", false, "MessageClickActions");
    assert.equal(program.stops, 1);
});

test("AlwaysExpandRoles looks for the button when a profile was loaded", () => {
    const program = useWindow(), t = start([alwaysExpandRoles]);
    const profile = (count: number) => ({ user: { id: ANN }, guild_member: { roles: Array.from({ length: count }, (_, i) => id(200 + i)) } });
    t.response("GET", `/users/${ANN}/profile`, profile(2));
    t.response("GET", `/users/${ANN}/profile`, { user: { id: ANN } });
    assert.ok(!program.told.some(line => line.startsWith("roles")), "with few roles there is no button");
    t.response("GET", `/users/${ANN}/profile`, profile(9));
    assert.equal(program.told.at(-1), "roles\tView All Roles\tRoles");
    const { length } = program.told;
    t.response("GET", `/users/${ANN}/profile`, null, 404);
    assert.equal(program.told.length, length);
    t.set("enabled", false);
});

test("StreamerModeOnStream uses the shortcut once for each stream of the user, and undoes only what it did", () => {
    const program = useWindow(), t = start([streamerModeOnStream]), keys = () => program.told.filter(line => line.startsWith("keys")).length;
    const stream = (user: string) => ({ stream_key: `guild:${GUILD}:${VOICE}:${user}` });
    t.dispatch("STREAM_CREATE", stream(ANN));
    t.dispatch("STREAM_DELETE", stream(ME));
    assert.equal(keys(), 0);
    const after = ["STREAM_CREATE", "STREAM_CREATE", "STREAM_DELETE", "STREAM_DELETE", "STREAM_CREATE"].map(event => { t.dispatch(event, stream(ME)); return keys(); });
    assert.deepEqual(after, [1, 1, 2, 2, 3]);
    assert.match(program.told.find(line => line.startsWith("keys"))!, /^keys\t\d+\t\d{13}\t17\t18\t123$/);
    // The client signs in anew during the stream
    t.signIn(ME, READY);
    assert.equal(keys(), 3);
    t.dispatch("STREAM_DELETE", stream(ME));
    assert.equal(keys(), 4);
    t.dispatch("STREAM_CREATE", stream(ME));
    t.set("enabled", false);
    assert.equal(keys(), 6, "undone when it is switched off");

    t.set("enabled", true);
    for (const shortcut of ["a", "Shift+A", "Ctrl+Enter", "", "Ctrl", "Ctrl+constructor", "Alt+F4", "Ctrl+Alt+F4"]) {
        t.set("shortcut", shortcut);
        t.dispatch("STREAM_CREATE", stream(ME));
        t.dispatch("STREAM_DELETE", stream(ME));
    }
    assert.deepEqual([keys(), t.notifications.length], [6, 8]);
    t.set("enabled", false);
});

test("StreamerModeOnStream says when the shortcut was not pressed, and does not think that the mode is on", async () => {
    const program = useWindow(), answer = (at = -1) => program.say(program.told.filter(line => line.startsWith("keys")).at(at)!.split("\t").slice(0, 2).join("\t")), t = start([streamerModeOnStream]), stream = { stream_key: `guild:${GUILD}:${VOICE}:${ME}` };
    t.dispatch("STREAM_CREATE", stream);
    answer();
    await t.pass(6000);
    assert.equal(t.notifications.length, 0);
    t.dispatch("STREAM_DELETE", stream);
    answer();
    t.dispatch("STREAM_CREATE", stream);
    // A late answer to an older one does not count
    answer(0);
    await t.pass(6000);
    assert.match(t.notifications[0].body, /was not switched on/);
    const { length } = program.told;
    t.dispatch("STREAM_DELETE", stream);
    assert.equal(program.told.length, length, "there is nothing to switch off");
    t.set("enabled", false);
});

test("the program is told everything again when it had ended", () => {
    const program = useWindow(), t = start([betterGifPicker, characterCounter]);
    program.end();
    program.told.length = 0;
    t.set("enabled", false, "CharacterCounter");
    t.set("enabled", true, "CharacterCounter");
    assert.ok(program.told.includes("gifs\tFavorites"));
    assert.deepEqual(program.told.findLast(line => line.startsWith("on"))!.split("\t").slice(1).sort(), ["counter", "gifs"]);
    t.set("enabled", false, "CharacterCounter");
    t.set("enabled", false, "BetterGifPicker");
});

test(".debug window copies a report of the window, or says that there was none", async () => {
    const program = useWindow(), copied: string[] = [];
    mock.method(system, "copy", async (text: string) => void copied.push(text));
    const t = start([supportHelper]), asking = t.command(".debug window", { channel: CHANNEL });
    await t.pass(1500);
    assert.match(program.told.at(-1)!, /^report\tFavorites\t/);
    program.say("report\t3 parts in 2 ms\tButton Reply [reply-self]");
    assert.match((await asking)!.content, /Button Reply \[reply-self\]/);
    assert.match(copied[0], /3 parts in 2 ms\nButton Reply/);
    assert.equal(program.stops, 1);
    const both = [t.command(".debug window", { channel: CHANNEL }), t.command(".debug window", { channel: CHANNEL })];
    assert.match((await both[1])!.content, /Another report/);
    t.set("enabled", false);
    assert.match((await both[0])!.content, /did not answer/);
    assert.equal(program.stops, 2);
    t.set("enabled", true);
    const none = t.command(".debug window", { channel: CHANNEL });
    await t.pass(1500);
    await t.pass(6000);
    // The answer to the command itself does not wait that long
    assert.match(`${(await none)!.content} ${t.dispatched.at(-1)?.d.content}`, /did not answer/);
});
