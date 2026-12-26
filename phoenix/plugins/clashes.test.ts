/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// What only shows when several plugins are on, when there are two accounts, or when the client sends back what it was shown

import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { NOW, runPlugin, runPlugins } from "../engine/testing.ts";
import type { PhoenixPlugin } from "../engine/types.ts";
import addAttachments from "./addAttachments.ts";
import anonymiseFileNames from "./anonymiseFileNames.ts";
import blurNsfw from "./blurNsfw.ts";
import callTimer from "./callTimer.ts";
import hideMedia from "./hideMedia.ts";
import imageLink from "./imageLink.ts";
import { plugins } from "./index.ts";
import messageLogger from "./messageLogger.ts";
import noMosaic from "./noMosaic.ts";
import noReplyMention from "./noReplyMention.ts";
import noServerEmojis from "./noServerEmojis.ts";
import previewMessage from "./previewMessage.ts";
import serverListIndicators from "./serverListIndicators.ts";
import { browser } from "./shared/pages.ts";
import showMeYourName from "./showMeYourName.ts";
import silentMessageToggle from "./silentMessageToggle.ts";
import translate from "./translate.ts";
import typingIndicator from "./typingIndicator.ts";
import voiceMessages from "./voiceMessages.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), GUILD = id(10), CHANNEL = id(20), VOICE = id(21), MESSAGE = id(50);
const MESSAGES = `/channels/${CHANNEL}/messages`, LOAD = `GET ${MESSAGES}?limit=1&around=${MESSAGE}`;
const LINK = "https://example.com/a.png";
const READY = {
    guilds: [{
        id: GUILD, properties: { name: "Guild", owner_id: ME }, channels: [{ id: CHANNEL, type: 0, name: "general" }, { id: VOICE, type: 2, name: "Voice" }],
        roles: [{ id: GUILD, name: "@everyone", permissions: "0", position: 0, color: 0 }]
    }],
    merged_members: [[{ user_id: ME, roles: [] }]]
};
const image = (name = "cat.png") => ({ id: id(60), filename: name, size: 10, url: `https://cdn.discordapp.com/attachments/1/2/${name}`, proxy_url: `https://media.discordapp.net/attachments/1/2/${name}`, content_type: "image/png", width: 1, height: 1 });
const message = (more: object = {}): any => ({
    id: MESSAGE, channel_id: CHANNEL, guild_id: GUILD, type: 0, author: { id: ANN, username: "ann" }, content: "hello", timestamp: new Date(NOW).toISOString(),
    attachments: [], embeds: [], mentions: [], flags: 0, ...more
});

/** Runs plugins in the order of the engine. */
function start(some: PhoenixPlugin<any>[], settings = {}) {
    const t = runPlugins(plugins.filter(plugin => some.includes(plugin)), settings);
    t.signIn(ME, READY);
    return t;
}
const load = (t: ReturnType<typeof start>, sent: any) => t.response("GET", MESSAGES, [sent]).body[0];
const loadLater = async (t: ReturnType<typeof start>, sent: any) => (await t.responseLater("GET", MESSAGES, [sent])).body[0];

afterEach(() => mock.restoreAll());

test("a link that gets its embed later is not an edit", () => {
    const t = start([imageLink, messageLogger]), sent = message({ content: LINK, embeds: [{ type: "image", url: LINK }] });
    t.dispatch("MESSAGE_CREATE", message({ content: LINK }));
    assert.equal(t.dispatch("MESSAGE_UPDATE", sent).d.content, `${LINK} \u2060`);
    assert.equal(load(t, sent).content, `${LINK} \u2060`);
    assert.equal(t.dispatch("MESSAGE_UPDATE", message({ content: "new" })).d.content, `-# ${LINK} (edited)\nnew`);
});

test("hidden media stays hidden with MessageLogger, also when the message is deleted, and with Translate", async () => {
    const t = start([hideMedia, messageLogger, translate, blurNsfw]), sent = message({ attachments: [image()] }), at = { channel: CHANNEL, replyTo: MESSAGE };
    t.dispatch("MESSAGE_CREATE", sent);
    t.dispatch("MESSAGE_CREATE", { ...sent, id: id(51) });
    t.answers[LOAD] = [sent];
    t.answers[`GET /channels/${CHANNEL}`] = { id: CHANNEL, type: 0, nsfw: false };
    await t.command(".hidemedia", at);
    const deleted = t.dispatch("MESSAGE_DELETE", { id: MESSAGE, channel_id: CHANNEL, guild_id: GUILD }).d;
    assert.deepEqual([deleted.attachments, deleted.content], [[], "hello\n-# (deleted)\n-# Media hidden"]);
    for (const shown of [t.dispatch("MESSAGE_UPDATE", sent).d, await loadLater(t, sent)]) assert.deepEqual([shown.attachments, shown.content], [[], "hello\n-# Media hidden"]);

    mock.method(globalThis, "fetch", async () => Response.json({ translation: "hallo", sourceLanguage: "en" }));
    t.dispatched.splice(0);
    await t.command(".translate", at);
    assert.deepEqual(t.dispatched.map(({ d }) => d.attachments), [[]]);
    assert.match(t.dispatched[0].d.content, /hallo/);

    await t.command(".hidemedia", at);
    assert.deepEqual(t.dispatched.at(-1)!.d.attachments, [image()]);
    assert.deepEqual(t.dispatch("MESSAGE_DELETE", { id: id(51), channel_id: CHANNEL }).d.attachments, [image()], "others are not hidden");
});

test(".attach gives nobody the name that AnonymiseFileNames hides", async () => {
    const t = start([addAttachments, anonymiseFileNames]), route = `PATCH ${MESSAGES}/${MESSAGE}`;
    t.answers[LOAD] = [message({ author: { id: ME, username: "me" } })];
    t.answers[route] = {};
    const files = ["my home.png", "SPOILER_my home.png"].map((filename, i) => ({ id: String(i), filename, title: "my home", uploaded_filename: `x-y/qwrt${i}.png` }));
    const attach = async () => {
        await t.command(".attach", { channel: CHANNEL, replyTo: MESSAGE, attachments: files });
        return (t.calls.at(-1)!.body as any).attachments;
    };
    assert.deepEqual(await attach(), files.map(({ title, ...file }, i) => ({ ...file, filename: ["qwrt0.png", "SPOILER_qwrt1.png"][i] })));
    t.set("enabled", false, "AnonymiseFileNames");
    assert.deepEqual(await attach(), files);
});

test("a voice message is sent with what other plugins do to messages, and never twice", async () => {
    const opened: string[] = [], real = globalThis.fetch;
    mock.method(browser, "open", (url: string) => void opened.push(url));
    mock.method(globalThis, "fetch", (url: string, options: any) => String(url).startsWith("https:") ? Promise.resolve(new Response()) : real(url, options));
    const t = start([voiceMessages, silentMessageToggle, noReplyMention]), post = `POST ${MESSAGES}`;
    t.answers[`POST /channels/${CHANNEL}/attachments`] = { attachments: [{ upload_url: "https://upload.example/1", upload_filename: "x/y" }] };
    t.answers[post] = 500;
    await t.command(".voice", { channel: CHANNEL, replyTo: MESSAGE });
    const { origin } = new URL(opened[0]);
    for (const body of ["one", "one", "two"]) {
        const { status } = await fetch(`${opened[0]}?type=audio%2Fogg&duration=1&waveform=AA`, { method: "POST", headers: { Origin: origin }, body });
        assert.equal(status, 400);
    }
    const sent = t.calls.filter(({ call }) => call === post).map(({ body }) => body as any);
    assert.deepEqual(sent.map(({ flags, allowed_mentions, enforce_nonce }) => [flags, allowed_mentions.replied_user, enforce_nonce]), Array(3).fill([1 << 13 | 1 << 12, false, true]));
    // Discord takes the same recording for the same message, and another one for a new one
    assert.equal(sent[0].nonce, sent[1].nonce);
    assert.notEqual(sent[1].nonce, sent[2].nonce);
    t.hub.close();
});

test("the overlay only shows the account that the client uses", () => {
    const t = start([callTimer, serverListIndicators], { ServerListIndicators: { mode: "servers" } });
    t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, guild_id: GUILD, channel_id: VOICE, session_id: `session of ${ME}` });
    assert.deepEqual(Object.keys(t.overlay).sort(), ["CallTimer/timer", "ServerListIndicators/counts"]);

    // A new connection that goes on with the same session takes nothing away
    t.close();
    const again = t.connect();
    again.send(6, { session_id: `session of ${ME}` });
    again.dispatch("RESUMED", {});
    assert.ok(t.overlay["CallTimer/timer"]);

    again.close();
    const other = t.connect();
    other.signIn(ANN, { guilds: [] });
    assert.deepEqual(Object.values(t.overlay).map(({ text }) => text), ["0 servers"]);
});

test("one account does not take away what another one shows", () => {
    const t = start([callTimer]);
    t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, guild_id: GUILD, channel_id: VOICE, session_id: `session of ${ME}` });
    t.connect().signIn(ANN);
    t.set("corner", "top-left", "CallTimer");
    assert.equal(t.overlay["CallTimer/timer"]?.place, "top-left");
    t.dispatch("VOICE_STATE_UPDATE", { user_id: ME, guild_id: GUILD, channel_id: null, session_id: `session of ${ME}` });
    assert.deepEqual(t.overlay, {});
});

test("NoMosaic leaves images where embeds are not shown", () => {
    const t = runPlugin(noMosaic), attachments = [image("a.png"), image("b.png")];
    t.signIn(ME);
    assert.equal(t.dispatch("MESSAGE_CREATE", message({ attachments, flags: 1 << 2 })).outcome, "pass");
    assert.equal(t.dispatch("MESSAGE_CREATE", message({ attachments })).d.embeds.length, 2);
});

test("a copy of a channel does not get the mark of TypingIndicator", () => {
    const t = start([typingIndicator]), create = (name: string) => t.request("POST", `/guilds/${GUILD}/channels`, { name, type: 0 }).body.name;
    t.dispatch("TYPING_START", { channel_id: CHANNEL, guild_id: GUILD, user_id: ANN });
    assert.deepEqual([create("general ✏️"), create("general-✏️"), create("draw-✏️"), create("✏️-art")], ["general", "general", "draw-✏️", "✏️-art"]);
    t.dispatch("CHANNEL_UPDATE", { id: CHANNEL, guild_id: GUILD, type: 0, name: "✏️-art" });
    const save = (name: string) => t.request("PATCH", `/channels/${CHANNEL}`, { name }).body.name;
    assert.deepEqual([save("✏️-art ✏️"), save("✏️-art-2-✏️"), save("✏️-art-2")], ["✏️-art", "✏️-art-2", "✏️-art-2"]);
});

test("NoServerEmojis also hides them when the server changes", () => {
    const t = runPlugin(noServerEmojis), emojis = [{ id: id(70), name: "a" }];
    t.signIn(ME, { guilds: [{ id: GUILD, emojis }] });
    assert.deepEqual(t.dispatch("GUILD_UPDATE", { id: GUILD, name: "New", emojis }).d.emojis, []);
    assert.equal(t.dispatch("GUILD_UPDATE", { id: GUILD, name: "New" }).outcome, "pass");
});

test("a nickname that is a part of the username is edited without what ShowMeYourName added", () => {
    const t = start([showMeYourName]), member = { user: { id: ANN, username: "annie" }, nick: "ann", roles: [] };
    assert.equal(t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [member] }).d.members[0].nick, "annie (ann)");
    const edit = (nick: string) => t.request("PATCH", `/guilds/${GUILD}/members/${ANN}`, { nick }).body.nick;
    assert.deepEqual([edit("annie (ann)"), edit("annie (anna)"), edit("Bob")], ["ann", "anna", "Bob"]);
});

test("every part of a long preview is by the user", async () => {
    const t = start([previewMessage], { PreviewMessage: { copyText: false } });
    const first = (await t.command(`.preview ${"word ".repeat(700)}`, { channel: CHANNEL }))!;
    assert.deepEqual([first, ...t.dispatched.map(({ d }) => d)].map(({ author }) => author.id), [ME, ME]);
});

test("the user's own profile is not changed before it is known whose account it is", () => {
    // The client edits its own name from what it got
    const t = runPlugins(plugins.filter(plugin => plugin === showMeYourName)), profile = { user: { id: ME, username: "me", global_name: "Boss" } };
    assert.equal(t.response("GET", `/users/${ME}/profile`, profile).outcome, "pass");
    t.signIn(ANN, READY);
    assert.equal(t.response("GET", `/users/${ME}/profile`, profile).body.user.global_name, "me (Boss)");
});
