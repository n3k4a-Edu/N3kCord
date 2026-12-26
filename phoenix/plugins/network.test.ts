/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, describe, mock, test } from "node:test";

import { createHub } from "../engine/hub.ts";
import { NOW, runPlugin } from "../engine/testing.ts";
import type { Frame } from "../engine/types.ts";
import anonymiseFileNames from "./anonymiseFileNames.ts";
import betterGifAltText from "./betterGifAltText.ts";
import clearURLs from "./clearURLs.ts";
import dearrow from "./dearrow.ts";
import fixCodeblockGap from "./fixCodeblockGap.ts";
import messageLinkEmbeds from "./messageLinkEmbeds.ts";
import messageLogger from "./messageLogger.ts";
import newGuildSettings from "./newGuildSettings.ts";
import noBlockedMessages from "./noBlockedMessages.ts";
import noProfileThemes from "./noProfileThemes.ts";
import noReplyMention from "./noReplyMention.ts";
import noTrack from "./noTrack.ts";
import onePingPerDM from "./onePingPerDM.ts";
import overrideForumDefaults from "./overrideForumDefaults.ts";
import relationshipNotifier from "./relationshipNotifier.ts";
import sendTimestamps from "./sendTimestamps.ts";
import { MESSAGE_LISTS, withBigintIds } from "./shared/messages.ts";
import silentMessageToggle from "./silentMessageToggle.ts";
import silentTyping from "./silentTyping.ts";
import textReplace from "./textReplace.ts";
import unindent from "./unindent.ts";

const ME = "100000000000000001", FRIEND = "100000000000000002", OTHER = "100000000000000003";
const GUILD = "200000000000000001", CHANNEL = "300000000000000001";
const MESSAGE = "400000000000000001", LINKED = "400000000000000002";
const MESSAGES = `/channels/${CHANNEL}/messages`;
const SILENT = 1 << 12;

type Run = ReturnType<typeof runPlugin>;
/** `runPlugin`, but the bodies can be looked into without a type. */
const start = runPlugin as (...options: Parameters<typeof runPlugin>) =>
    Omit<Run, "request" | "response"> & {
        request(method: string, route: string, body?: unknown): { outcome: unknown; body: any; };
        response(method: string, route: string, body: unknown, status?: number): { outcome: unknown; body: any; };
    };

const user = (id: string, username = "someone") => ({ id, username, discriminator: "0", global_name: null, avatar: null });
const message = (content: string, more: object = {}) => ({
    id: MESSAGE, channel_id: CHANNEL, guild_id: GUILD, author: user(OTHER), content, attachments: [], embeds: [], mentions: [], flags: 0, edited_timestamp: null, ...more
});
const fakeFetch = (answer: (url: string) => { status?: number; body?: unknown; }) =>
    mock.method(globalThis, "fetch", async (url: string) => {
        const { status = 200, body = null } = answer(String(url));
        return new Response(JSON.stringify(body), { status });
    });

afterEach(() => mock.restoreAll());

test("every plugin is named after a file and the Vencord plugin it comes from", () => {
    const all = [
        anonymiseFileNames, betterGifAltText, clearURLs, dearrow, fixCodeblockGap, messageLinkEmbeds, messageLogger, newGuildSettings, noBlockedMessages,
        noProfileThemes, noReplyMention, noTrack, onePingPerDM, overrideForumDefaults, relationshipNotifier, sendTimestamps, silentMessageToggle,
        silentTyping, textReplace, unindent
    ];
    assert.equal(new Set(all.map(plugin => plugin.name)).size, 20);
    for (const plugin of all) {
        assert.equal(plugin.vencord, plugin.name);
        assert.ok(plugin.authors.length && plugin.description);
        // A global pattern would remember where it stopped and skip every other call.
        for (const pattern of [plugin.requests, plugin.responses]) assert.ok(!pattern?.global);
    }
});

test("message lists are recognised, and other routes are not read", () => {
    for (const route of [MESSAGES, `${MESSAGES}/${MESSAGE}`, `${MESSAGES}/pins`, `/channels/${CHANNEL}/pins`, `/guilds/${GUILD}/messages/search`]) assert.match(`GET ${route}`, MESSAGE_LISTS);
    for (const call of [`POST ${MESSAGES}`, `GET /channels/${CHANNEL}`, `GET ${MESSAGES}/${MESSAGE}/reactions/x`, "GET /users/@me"]) assert.doesNotMatch(call, MESSAGE_LISTS);
});

test("REST ids are converted for an ETF connection, and nothing else is", () => {
    assert.deepEqual(
        withBigintIds({ id: MESSAGE, content: OTHER, author: { id: OTHER }, mention_roles: [GUILD], nonce: "123456789012345678", components: [{ custom_id: OTHER }], type: 0, webhook_id: null }),
        { id: BigInt(MESSAGE), content: OTHER, author: { id: BigInt(OTHER) }, mention_roles: [BigInt(GUILD)], nonce: "123456789012345678", components: [{ custom_id: OTHER }], type: 0, webhook_id: null }
    );
});

test("ClearURLs removes tracking parameters by whole name", async () => {
    fakeFetch(() => ({
        body: {
            providers: {
                x: { urlPattern: "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?x\\.com", rules: ["s", "ref_?src"], exceptions: ["^https?:\\/\\/x\\.com\\/keep"] },
                shop: { urlPattern: "^https?:\\/\\/shop\\.com", rawRules: ["\\/ref=[^/?]*"] },
                global: { urlPattern: ".*", rules: ["utm_[a-z]*"] }
            }
        }
    }));
    const run = start(clearURLs);
    await run.pass();
    const send = (content: string, method = "POST", route = MESSAGES) => run.request(method, route, { content }).body.content;

    assert.equal(send("look https://x.com/a?s=20&status=5&utm_source=b, nice"), "look https://x.com/a?status=5, nice");
    assert.equal(send("<https://x.com/a?s=20>"), "<https://x.com/a>");
    assert.equal(send("https://shop.com/item/ref=abc?color=red"), "https://shop.com/item?color=red");
    assert.equal(send("https://x.com/keep?s=20"), "https://x.com/keep?s=20");
    assert.equal(send("https://EXAMPLE.com?q=a b"), "https://EXAMPLE.com?q=a b", "an address without tracking stays exactly as it was written");
    assert.equal(send("https://x.com/a?s=20", "PATCH", `${MESSAGES}/${MESSAGE}`), "https://x.com/a");
    assert.equal(run.request("POST", `/channels/${CHANNEL}/threads`, { name: "post", message: { content: "https://x.com/a?s=1" } }).body.message.content, "https://x.com/a");
    assert.equal(run.request("PATCH", `${MESSAGES}/${MESSAGE}`, { flags: 4 }).outcome, "pass");
});

test("SilentTyping answers the client itself, except in listed channels", () => {
    const run = start(silentTyping, { showTypingIn: `1, ${CHANNEL}` });
    assert.deepEqual(run.request("POST", "/channels/300000000000000009/typing").outcome, { status: 204, body: null });
    assert.equal(run.request("POST", `/channels/${CHANNEL}/typing`).outcome, "pass");
    assert.equal(run.request("POST", MESSAGES, { content: "hi" }).outcome, "pass");
});

test("NoReplyMention turns off reply pings and leaves other mentions on", () => {
    const run = start(noReplyMention);
    const reply = { content: "hi", message_reference: { channel_id: CHANNEL, message_id: MESSAGE } };
    assert.deepEqual(run.request("POST", MESSAGES, reply).body.allowed_mentions, { parse: ["users", "roles", "everyone"], replied_user: false });
    assert.deepEqual(run.request("POST", MESSAGES, { ...reply, allowed_mentions: { users: ["1"] } }).body.allowed_mentions, { users: ["1"], replied_user: false });
    assert.equal(run.request("POST", MESSAGES, { content: "hi" }).outcome, "pass");
    assert.equal(run.request("POST", MESSAGES, { message_reference: { type: 1, message_id: MESSAGE } }).outcome, "pass", "a forward pings nobody");
});

test("NoReplyMention knows listed users and roles from the messages it saw", () => {
    const isPinged = (run: ReturnType<typeof start>, id: string) =>
        run.request("POST", MESSAGES, { message_reference: { message_id: id } }).body.allowed_mentions?.replied_user !== false;

    const only = start(noReplyMention, { userList: FRIEND, roleList: "7", shouldPingListed: "only" });
    only.dispatch("MESSAGE_CREATE", message("", { id: 11n, author: user(FRIEND) }));
    only.dispatch("MESSAGE_CREATE", message("", { id: "12", member: { roles: ["7"] } }));
    only.response("GET", MESSAGES, [message("", { id: "13" })]);
    assert.deepEqual(["11", "12", "13", "14"].map(id => isPinged(only, id)), [true, true, false, false]);

    const except = start(noReplyMention, { userList: FRIEND, shouldPingListed: "except" });
    except.response("GET", MESSAGES, [message("", { id: "11", author: user(FRIEND) })]);
    assert.deepEqual(["11", "14"].map(id => isPinged(except, id)), [false, true]);
});

test("AnonymiseFileNames renames an upload in both requests", () => {
    const run = start(anonymiseFileNames, { randomisedLength: 9 });
    const upload = run.request("POST", `/channels/${CHANNEL}/attachments`, { files: [{ id: "0", filename: "SPOILER_my home.tar.gz", file_size: 5 }, { id: "1", filename: "Makefile" }] }).body.files;
    assert.match(upload[0].filename, /^SPOILER_[0-9a-z]{9}\.tar\.gz$/);
    assert.match(upload[1].filename, /^[0-9a-z]{9}$/);
    assert.equal(upload[0].file_size, 5);

    const sent = { attachments: [{ id: "0", filename: "my home.png", title: "my home", uploaded_filename: "a/b.png" }] };
    const [file] = run.request("POST", MESSAGES, sent).body.attachments;
    assert.match(file.filename, /^[0-9a-z]{9}\.png$/);
    assert.ok(!("title" in file));
    assert.equal(file.uploaded_filename, "a/b.png");

    assert.equal(run.request("PATCH", `${MESSAGES}/${MESSAGE}`, { attachments: [{ id: MESSAGE, filename: "old.png" }] }).outcome, "pass", "files that are already sent keep their name");
    assert.equal(run.request("POST", MESSAGES, { ...sent, flags: 1 << 13 }).outcome, "pass", "voice messages stay as they are");

    run.set("method", "consistent");
    assert.equal(run.request("POST", MESSAGES, sent).body.attachments[0].filename, "image.png");
    run.set("method", "timestamp");
    assert.equal(run.request("POST", MESSAGES, sent).body.attachments[0].filename, `${NOW}.png`);
});

test("TextReplace applies its rules in order and only to new messages", () => {
    const run = start(textReplace, { rules: " brb  =>  be right back ;;/(\\d+) usd/i => $1 dollars\n:) => $&\\n;;/^gone$/ =>" });
    const send = (content: string) => run.request("POST", MESSAGES, { content }).body.content;
    assert.equal(send("brb"), "be right back");
    assert.equal(send("abrbc 5 USD"), "abrbc 5 dollars");
    assert.equal(send("ok :) ok"), "ok $&\n ok", "a simple rule is not a pattern");
    assert.equal(send("gone"), "gone", "Discord refuses empty messages");
    assert.equal(run.request("PATCH", `${MESSAGES}/${MESSAGE}`, { content: "brb" }).outcome, "pass");
    assert.equal(run.request("POST", "/channels/1102784112584040479/messages", { content: "brb" }).outcome, "pass");
});

test("TextReplace reports a broken rule without its text and keeps the others", () => {
    const run = start(textReplace, { rules: "/(secret/ => x;;a => b" });
    assert.equal(run.request("POST", MESSAGES, { content: "a" }).body.content, "b");
    assert.deepEqual(run.logs, ["TextReplace: Rule 1 is not a valid regular expression."]);
});

test("SendTimestamps turns times into timestamps in the future", () => {
    const run = start(sendTimestamps);
    const send = (content: string) => run.request("POST", MESSAGES, { content }).body.content;
    const at = (hours: number, minutes: number) => {
        const date = new Date(NOW);
        date.setHours(hours, minutes, 0, 0);
        if (date.getTime() < NOW) date.setDate(date.getDate() + 1);
        return `<t:${date.getTime() / 1000}:t>`;
    };
    assert.equal(send("at `17:59` or `3:51PM`"), `at ${at(17, 59)} or ${at(15, 51)}`);
    assert.equal(send("at `0:01`"), `at ${at(0, 1)}`);
    assert.equal(send("at 17:59 or `99:99`"), "at 17:59 or `99:99`");
});

test("Unindent works on code you send and code you get", () => {
    const run = start(unindent);
    const code = "a\n```js\n    if (x)\n\ty()\n      z()\n```\n    b", clean = "a\n```js\nif (x)\ny()\n  z()\n```\n    b";
    assert.equal(run.request("POST", MESSAGES, { content: code }).body.content, clean);
    assert.equal(run.dispatch("MESSAGE_CREATE", message(code, { referenced_message: message(code) })).d.referenced_message.content, clean);
    assert.equal(run.response("GET", MESSAGES, [message(code)]).body[0].content, clean);
    assert.equal(run.response("GET", `/guilds/${GUILD}/messages/search`, { messages: [[message(code)]] }).body.messages[0][0].content, clean);
    assert.equal(run.response("GET", MESSAGES, { message: "Missing Access", code: 50001 }, 403).outcome, "pass");
    for (const same of ["```  one line```", "```\n```", "```\na\n  b\n```", "no code"]) assert.equal(run.dispatch("MESSAGE_CREATE", message(same)).outcome, "pass", same);
});

test("FixCodeblockGap joins only text that does not need its own line", () => {
    const run = start(fixCodeblockGap);
    run.signIn(ME);
    const get = (content: string, author = OTHER) => run.dispatch("MESSAGE_CREATE", message(content, { author: user(author) })).d.content;
    assert.equal(get("```\na\n```\ntext ```b```\nmore"), "```\na\n```text ```b```more");
    assert.equal(get("```\na\n```\n\ntext"), "```\na\n```\ntext");
    for (const same of ["```\na\n```\n# title", "```\na\n```\n- item", "```\na\n```\n`x`", "```\na\n```\n> quote", "```\na\n```\n"]) assert.equal(get(same), same);
    assert.equal(get("```\na\n```\ntext", ME), "```\na\n```\ntext", "editing your own message must not lose the line break");
});

test("FixCodeblockGap leaves a second code block as it is", () => {
    const run = start(fixCodeblockGap);
    const get = (content: string) => run.dispatch("MESSAGE_CREATE", message(content)).d.content;
    assert.equal(get("```\na\n```\n```\ncode\n```"), "```\na\n```\n```\ncode\n```");
    assert.equal(get("```a```\n# title\n```\ncode\n```\ntext"), "```a```\n# title\n```\ncode\n```text");
});

test("SilentMessageToggle keeps the other flags", () => {
    const run = start(silentMessageToggle);
    assert.equal(run.request("POST", MESSAGES, { content: "hi" }).body.flags, SILENT);
    assert.equal(run.request("POST", MESSAGES, { content: "hi", flags: 4 }).body.flags, SILENT | 4);
    assert.equal(run.request("PATCH", `${MESSAGES}/${MESSAGE}`, { content: "hi" }).outcome, "pass");
});

/** Like `runPlugin`, but shows the name of the event too, and with ids as on an ETF connection. */
function runLogger(settings: Record<string, unknown> = {}) {
    const dispatched: Frame[] = [];
    const hub = createHub({ plugins: [messageLogger], read: () => ({ MessageLogger: { enabled: true, ...settings } }), notify() { }, log: assert.fail });
    const session = hub.open({ send() { }, dispatch: frame => dispatched.push(frame) });
    session.onDispatch({ op: 0, t: "READY", s: 1, d: { user: { id: BigInt(ME) }, session_id: "s" } });
    return {
        hub, dispatched,
        dispatch(t: string, d: any) {
            const frame: Frame = { op: 0, t, s: 2, d: structuredClone(d) };
            return { outcome: session.onDispatch(frame), ...frame };
        }
    };
}
const etf = (value: object) => withBigintIds(value);

test("MessageLogger keeps a deleted message as a complete, marked message", () => {
    const run = runLogger();
    const original = etf(message("hello", { attachments: [{ id: LINKED, url: "u" }] }));
    assert.equal(run.dispatch("MESSAGE_CREATE", original).outcome, "pass");
    const { outcome, t, d } = run.dispatch("MESSAGE_DELETE", etf({ id: MESSAGE, channel_id: CHANNEL, guild_id: GUILD }));
    assert.equal(outcome, "changed");
    assert.equal(t, "MESSAGE_UPDATE");
    assert.deepEqual(d, { ...original, content: "hello\n-# (deleted)" });
    assert.equal(run.dispatch("MESSAGE_DELETE", { id: 5n, channel_id: 6n }).outcome, "pass", "an unknown message is deleted as usual");
    run.hub.close();
});

test("MessageLogger knows messages from the history, with ids that fit the connection", () => {
    const run = runLogger();
    run.hub.response({ method: "GET", route: MESSAGES, query: new URLSearchParams(), status: 200, body: [message("old", { guild_id: undefined })] }, async () => ({ status: 404, body: null }));
    const { d } = run.dispatch("MESSAGE_DELETE", etf({ id: MESSAGE, channel_id: CHANNEL, guild_id: GUILD }));
    assert.equal(d.content, "old\n-# (deleted)");
    assert.deepEqual([d.id, d.guild_id, d.author.id], [BigInt(MESSAGE), BigInt(GUILD), BigInt(OTHER)]);
    run.hub.close();
});

test("MessageLogger splits a bulk delete into kept and unknown messages", () => {
    const run = runLogger();
    run.dispatch("MESSAGE_CREATE", message("one"));
    const mixed = run.dispatch("MESSAGE_DELETE_BULK", { ids: [MESSAGE, "9"], channel_id: CHANNEL, guild_id: GUILD });
    assert.deepEqual([mixed.t, mixed.d.ids], ["MESSAGE_DELETE_BULK", ["9"]]);
    assert.deepEqual(run.dispatched.map(({ t, d }) => [t, d.content]), [["MESSAGE_UPDATE", "one\n-# (deleted)"]]);
    assert.equal(run.dispatch("MESSAGE_DELETE_BULK", { ids: [MESSAGE], channel_id: CHANNEL }).outcome, "drop");
    run.hub.close();
});

test("MessageLogger shows earlier versions, also after a new embed and a reload of the channel", () => {
    const run = start(messageLogger);
    run.signIn(ME);
    run.dispatch("MESSAGE_CREATE", message("one\ntwo", { attachments: [{ id: "1" }] }));
    const edited = run.dispatch("MESSAGE_UPDATE", message("three", { attachments: [] })).d;
    assert.equal(edited.content, "-# one\n-# two (edited)\nthree");
    assert.deepEqual(edited.attachments, [{ id: "1" }]);
    assert.equal(run.dispatch("MESSAGE_UPDATE", message("three", { embeds: [{}] })).d.content, "-# one\n-# two (edited)\nthree");
    assert.equal(run.response("GET", MESSAGES, [message("three")]).body[0].content, "-# one\n-# two (edited)\nthree");
    assert.equal(run.dispatch("MESSAGE_DELETE", { id: MESSAGE, channel_id: CHANNEL }).d.content, "-# one\n-# two (edited)\nthree\n-# (deleted)");
});

test("an earlier version with a code block does not swallow the current one", () => {
    const run = start(messageLogger);
    run.dispatch("MESSAGE_CREATE", message("```js\na\n```text"));
    assert.equal(run.dispatch("MESSAGE_UPDATE", message("new")).d.content, "-# js\n-# a\n-# text (edited)\nnew");
});

test("MessageLogger never changes the text of your own edited messages", () => {
    const run = start(messageLogger);
    run.signIn(ME);
    run.dispatch("MESSAGE_CREATE", message("one", { author: user(ME) }));
    assert.equal(run.dispatch("MESSAGE_UPDATE", message("two", { author: user(ME) })).outcome, "pass");
});

test("MessageLogger leaves out what it is told to ignore, and ephemeral messages", () => {
    const isKept = (settings: Record<string, unknown>, more: object = {}) => {
        const run = start(messageLogger, settings);
        run.signIn(ME);
        run.dispatch("MESSAGE_CREATE", message("x", more));
        return run.dispatch("MESSAGE_DELETE", { id: MESSAGE, channel_id: CHANNEL, guild_id: GUILD }).outcome === "changed";
    };
    assert.ok(isKept({}));
    assert.ok(isKept({}, { author: user(ME) }));
    assert.ok(!isKept({}, { author: { ...user(OTHER), bot: true } }));
    assert.ok(!isKept({}, { flags: 64 }));
    assert.ok(!isKept({ ignoreSelf: true }, { author: user(ME) }));
    assert.ok(!isKept({ ignoreUsers: OTHER }));
    assert.ok(!isKept({ ignoreChannels: `1, ${CHANNEL}` }));
    assert.ok(!isKept({ ignoreGuilds: GUILD }));
    assert.ok(!isKept({ logDeletes: false }));
});

test("MessageLogger ignores the threads and channels in an ignored channel or category", () => {
    const CATEGORY = "300000000000000002", THREAD = "300000000000000003", LATER = "300000000000000004";
    for (const convert of [(value: any) => value, etf]) {
        const run = start(messageLogger, { ignoreChannels: `${CATEGORY},${OTHER}` });
        run.signIn(ME, { guilds: [convert({ id: GUILD, channels: [{ id: CHANNEL, type: 0, parent_id: CATEGORY }], threads: [{ id: THREAD, type: 11, parent_id: OTHER }] })] });
        run.dispatch("THREAD_CREATE", convert({ id: LATER, type: 11, parent_id: OTHER }));
        for (const [channel, isIgnored] of [[CHANNEL, true], [THREAD, true], [LATER, true], ["300000000000000005", false]] as const) {
            run.dispatch("MESSAGE_CREATE", convert(message("x", { id: LINKED, channel_id: channel })));
            assert.equal(run.dispatch("MESSAGE_DELETE", convert({ id: LINKED, channel_id: channel, guild_id: GUILD })).outcome, isIgnored ? "pass" : "changed", channel);
        }
    }
});

test("MessageLogger does not log edits of ephemeral messages, which bots rewrite all the time", () => {
    const run = start(messageLogger, { ignoreBots: false });
    run.dispatch("MESSAGE_CREATE", message("1 of 9", { flags: 64 }));
    assert.equal(run.dispatch("MESSAGE_UPDATE", message("2 of 9", { flags: 64 })).outcome, "pass");
});

test("MessageLogger stops a new message from taking the place of another", () => {
    const run = start(messageLogger);
    run.signIn(ME);
    run.dispatch("MESSAGE_CREATE", message("evidence"));
    assert.ok(!("nonce" in run.dispatch("MESSAGE_CREATE", message("", { id: "8", nonce: MESSAGE })).d));
    assert.equal(run.dispatch("MESSAGE_CREATE", message("", { id: "9", nonce: "77" })).d.nonce, "77");
});

test("NoTrack blocks analytics but lets the events for badges through", () => {
    const run = start(noTrack);
    const blocked = { status: 204, body: null };
    const badge = { type: "launch_game", properties: {} }, stream = { type: "video_stream_started", properties: { context: "stream", participant_type: "streamer" } };
    const events = [{ type: "channel_opened", properties: {} }, badge, stream, { type: "video_stream_started", properties: { context: "stream", participant_type: "receiver" } }];
    assert.deepEqual(run.request("POST", "/science", { token: "t", events }).body, { token: "t", events: [badge, stream] });
    assert.deepEqual(run.request("POST", "/science", { events: events.slice(0, 1) }).outcome, blocked);
    assert.deepEqual(run.request("POST", "/metrics/v2", { metrics: [] }).outcome, blocked);
    run.set("allowBadgeTracking", false);
    assert.deepEqual(run.request("POST", "/science", { events }).outcome, blocked);
});

test("BetterGifAltText names GIFs after their link or file", () => {
    const run = start(betterGifAltText);
    run.signIn(ME);
    const gifv = { type: "gifv", url: "https://tenor.com/view/happy-cat-gif-12345", video: { url: "v" }, thumbnail: { url: "t", description: "My own" } };
    const file = (filename: string, content_type = "image/gif") => ({ filename, content_type });
    const { d } = run.dispatch("MESSAGE_CREATE", message("", { embeds: [gifv], attachments: [file("dancing_dog.gif"), file("a.png", "image/png")] }));
    assert.equal(d.embeds[0].video.description, "GIF - happy cat gif");
    assert.equal(d.embeds[0].thumbnail.description, "My own");
    assert.deepEqual(d.attachments.map((f: any) => f.description), ["GIF - dancing dog", undefined]);
    assert.equal(run.dispatch("MESSAGE_CREATE", message("", { author: user(ME), attachments: [file("dancing_dog.gif")] })).outcome, "pass");
});

const relationship = (id: string, type: number, name: string) => ({ id, type, user: user(id, name) });
const relations = {
    relationships: [relationship(FRIEND, 1, "ali"), relationship(OTHER, 3, "omar")],
    guilds: [{ id: GUILD, properties: { name: "Club" } }],
    private_channels: [{ id: CHANNEL, type: 3, name: null, recipient_ids: [FRIEND] }]
};

test("RelationshipNotifier tells who removed you, and stays quiet when it was you", async () => {
    const run = start(relationshipNotifier);
    const texts = () => run.notifications.splice(0).map(({ body }) => body);
    run.signIn("9001", relations);

    run.dispatch("RELATIONSHIP_REMOVE", { id: FRIEND, type: 1 });
    run.dispatch("RELATIONSHIP_REMOVE", { id: BigInt(OTHER), type: 3 });
    run.dispatch("GUILD_DELETE", { id: GUILD, unavailable: true });
    run.dispatch("GUILD_DELETE", { id: GUILD });
    run.dispatch("CHANNEL_DELETE", { id: CHANNEL, type: 3 });
    await run.pass();
    assert.deepEqual(texts().sort(), [
        "A friend request from omar has been removed.", "You were removed from the group ali.", "You were removed from the server Club.", "ali removed you as a friend."
    ]);

    run.signIn("9002", relations);
    for (const route of [`/users/@me/relationships/${FRIEND}`, `/users/@me/guilds/${GUILD}`, `/channels/${CHANNEL}`]) assert.equal(run.request("DELETE", route).outcome, "pass");
    run.dispatch("RELATIONSHIP_REMOVE", { id: FRIEND, type: 1 });
    run.dispatch("GUILD_DELETE", { id: GUILD });
    run.dispatch("CHANNEL_DELETE", { id: CHANNEL, type: 3 });
    await run.pass();
    assert.deepEqual(texts(), []);
});

test("RelationshipNotifier never asks Discord for a name it does not know, and forgets a request that failed", async () => {
    const run = start(relationshipNotifier);
    run.signIn("9003");
    run.dispatch("RELATIONSHIP_REMOVE", { id: FRIEND, type: 1 });
    await run.pass();
    assert.deepEqual(run.notifications.map(({ body }) => body), ["Unknown user removed you as a friend."]);

    run.request("DELETE", `/users/@me/relationships/${FRIEND}`);
    await run.pass(31_000);
    run.dispatch("RELATIONSHIP_REMOVE", { id: FRIEND, type: 1 });
    await run.pass();
    assert.equal(run.notifications.length, 2);
    assert.deepEqual(run.calls, []);
});

test("RelationshipNotifier finds what changed while the connection was lost", async () => {
    const run = start(relationshipNotifier);
    run.signIn("9004", relations);
    run.close();
    const next = run.connect();
    next.signIn("9004", { guilds: [{ id: GUILD, unavailable: true }], relationships: [relationship(OTHER, 1, "omar")], private_channels: [] });
    next.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
    await run.pass();
    assert.deepEqual(run.notifications.map(({ body }) => body).sort(), ["You are no longer friends with ali.", "You are no longer in the group ali."]);
});

describe("RelationshipNotifier between two starts of N3kCord", () => {
    type Saved = ReturnType<typeof start>["saved"];
    /** Starts N3kCord with what the last one saved. */
    function startWith(saved: Saved = {}, settings = {}) {
        const run = start(relationshipNotifier, settings);
        Object.assign(run.saved, saved);
        return { ...run, texts: () => run.notifications.splice(0).map(({ body }) => body).sort() };
    }
    /** What is saved after a sign-in with everything. */
    function savedBefore() {
        const run = startWith();
        run.signIn("1", relations);
        assert.deepEqual(run.texts(), [], "nothing is known on the first start");
        run.hub.close();
        return run.saved;
    }

    test("tells what happened meanwhile, once", async () => {
        const run = startWith(savedBefore());
        run.signIn("1", { relationships: [], private_channels: [] });
        run.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
        await run.pass();
        assert.deepEqual(run.texts(), [
            "Friend request from omar has been revoked.", "You are no longer friends with ali.", "You are no longer in the group ali.", "You are no longer in the server Club."
        ]);
        run.hub.close();

        const next = startWith(run.saved);
        next.signIn("1", { relationships: [], private_channels: [] });
        next.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
        await next.pass();
        assert.deepEqual(next.texts(), []);
    });

    test("says nothing about another account, with the setting off, or in an outage", async () => {
        const saved = savedBefore(), none = { relationships: [], private_channels: [] };
        for (const [id, ready, settings] of [
            ["2", none, {}], ["1", none, { offlineRemovals: false }],
            ["1", { ...relations, guilds: [{ id: GUILD, unavailable: true }] }, {}],
            ["1", { guilds: undefined }, {}]
        ] as const) {
            const run = startWith(structuredClone(saved), settings);
            run.signIn(id, ready);
            run.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
            await run.pass();
            assert.deepEqual(run.texts(), []);
        }

        // The server is still known by its name after an outage
        const run = startWith(saved);
        run.signIn("1", { ...relations, guilds: [{ id: GUILD, unavailable: true }] });
        run.dispatch("GUILD_DELETE", { id: GUILD, unavailable: true });
        run.hub.close();
        assert.deepEqual(Object.values(run.saved.RelationshipNotifier["state of 1"].guilds), ["Club"]);
    });

    test("does not repeat what was told, or tell what the user did", async () => {
        const run = startWith();
        run.signIn("1", relations);
        run.dispatch("RELATIONSHIP_REMOVE", { id: FRIEND, type: 1 });
        run.request("DELETE", `/users/@me/guilds/${GUILD}`);
        run.dispatch("GUILD_DELETE", { id: GUILD });
        await run.pass();
        assert.deepEqual(run.texts(), ["ali removed you as a friend."]);
        run.hub.close();

        const next = startWith(run.saved);
        next.signIn("1", { ...relations, guilds: [], relationships: relations.relationships.filter(({ id }) => String(id) !== FRIEND) });
        await next.pass();
        assert.deepEqual(next.texts(), []);
    });

    test("saves only ids and names, once for many events and only what changed", async () => {
        const run = startWith(), written = () => run.saved.RelationshipNotifier;
        run.signIn("1", { ...relations, users: [user("99", "stranger")] });
        for (let i = 0; i < 200; i++) run.dispatch("GUILD_CREATE", { id: String(1000 + i), name: `Server ${i}` });
        await run.pass(999);
        assert.equal(written(), undefined);
        await run.pass(1);
        const first = written(), { guilds, ...others } = first["state of 1"];
        assert.deepEqual(others, { users: { [FRIEND]: "ali", [OTHER]: "omar" }, relationships: { [FRIEND]: 1, [OTHER]: 3 }, groups: { [CHANNEL]: "ali" } });
        assert.equal(Object.keys(guilds).length, 201);

        run.dispatch("GUILD_UPDATE", { id: GUILD, name: "Club" });
        await run.pass(1000);
        assert.equal(written(), first, "not written again");
        run.dispatch("GUILD_UPDATE", { id: GUILD, name: "Cafe" });
        await run.pass(1000);
        assert.equal(written()["state of 1"].guilds[GUILD], "Cafe");
    });

    test("a connection that ends late does not save its old state over a newer one", async () => {
        const run = startWith();
        run.signIn("1", relations);
        await run.pass(1000);
        const next = run.connect();
        next.signIn("1", { ...relations, guilds: [] });
        await run.pass(1000);
        run.close();
        await run.pass(10 * 60_000);
        assert.deepEqual(run.saved.RelationshipNotifier["state of 1"].guilds, {});
    });

    test("a plugin that is switched on during a session keeps what was saved", async () => {
        const run = startWith(savedBefore());
        run.set("enabled", false);
        run.signIn("1", relations);
        run.set("enabled", true);
        run.dispatch("GUILD_DELETE", { id: GUILD });
        await run.pass(1000);
        assert.deepEqual(run.texts(), ["You were removed from the server Club."]);
        assert.deepEqual(Object.keys(run.saved.RelationshipNotifier["state of 1"].groups), [CHANNEL]);

        const fresh = startWith();
        fresh.set("enabled", false);
        fresh.signIn("1", relations);
        fresh.set("enabled", true);
        fresh.dispatch("GUILD_CREATE", { id: OTHER, name: "New" });
        await fresh.pass(1000);
        assert.deepEqual(fresh.saved, {}, "one new server is not everything");
    });
});

test("NewGuildSettings sets up a server after every way to join it", async () => {
    const run = start(newGuildSettings, { messages: "1", highlights: false });
    run.signIn(ME);
    const call = `PATCH /users/@me/guilds/${GUILD}/settings`;
    run.answers[call] = {};
    run.response("POST", "/invites/abc", { guild: { id: GUILD }, new_member: true });
    run.response("PUT", `/guilds/${GUILD}/members/@me`, {});
    run.dispatch("GUILD_JOIN_REQUEST_UPDATE", { guild_id: GUILD, status: "APPROVED", request: { user_id: ME } });
    run.response("POST", "/invites/abc", { guild: { id: GUILD }, new_member: false });
    run.response("POST", "/invites/abc", { channel: { id: "1", type: 3 } });
    run.response("POST", "/invites/abc", { message: "Unknown Invite" }, 404);
    run.dispatch("GUILD_JOIN_REQUEST_UPDATE", { guild_id: GUILD, status: "APPROVED", request: { user_id: OTHER } });
    await run.pass();
    const body = { muted: true, suppress_everyone: true, suppress_roles: true, mute_scheduled_events: true, notify_highlights: 0, message_notifications: 1 };
    assert.deepEqual(run.calls, [{ call, body }, { call, body }, { call, body }]);
});

test("OnePingPerDM silences everything after the first unread message", () => {
    const run = start(onePingPerDM);
    const dm = (more: object = {}) => message("hi", { guild_id: undefined, ...more });
    const pings = (more?: object) => !(run.dispatch("MESSAGE_CREATE", dm(more)).d.flags & SILENT);
    run.signIn(ME, { private_channels: [{ id: "5", type: 1 }], read_state: { entries: [{ id: "5", mention_count: 2 }, { id: GUILD, mention_count: 3 }] } });

    assert.ok(!pings({ channel_id: "5" }), "it was unread before the start");
    assert.deepEqual([pings(), pings(), pings()], [true, false, false]);
    run.request("POST", `${MESSAGES}/${MESSAGE}/ack`, { token: null });
    assert.deepEqual([pings(), pings()], [true, false]);
    run.dispatch("MESSAGE_ACK", { channel_id: CHANNEL, message_id: MESSAGE });
    assert.ok(pings());
    run.request("POST", "/read-states/ack-bulk", { read_states: [{ channel_id: CHANNEL, message_id: MESSAGE }] });
    assert.ok(pings());
    pings({ author: user(ME) });
    assert.ok(pings(), "answering reads the chat");
    assert.equal(run.dispatch("MESSAGE_CREATE", message("in a server")).outcome, "pass");
    assert.equal(run.dispatch("MESSAGE_CREATE", message("in a server")).outcome, "pass");
});

test("OnePingPerDM can be limited to groups and let mentions through", () => {
    const run = start(onePingPerDM, { channelToAffect: "group_dm", allowMentions: true });
    run.signIn(ME, { private_channels: [{ id: "6", type: 3 }] });
    const isSilent = (more: object) => !!(run.dispatch("MESSAGE_CREATE", message("hi", { guild_id: undefined, ...more })).d.flags & SILENT);
    assert.deepEqual([isSilent({}), isSilent({})], [false, false]);
    assert.deepEqual([isSilent({ channel_id: "6" }), isSilent({ channel_id: "6" }), isSilent({ channel_id: "6", mentions: [user(ME)] })], [false, true, false]);
});

test("NoProfileThemes keeps your own colours", () => {
    const run = start(noProfileThemes);
    run.signIn(ME);
    const profile = { user_profile: { bio: "About me", theme_colors: [111, 222] }, guild_member_profile: { theme_colors: [333, 444] } };
    assert.deepEqual(run.response("GET", `/users/${OTHER}/profile`, profile).body, { user_profile: { bio: "About me", theme_colors: null }, guild_member_profile: { theme_colors: null } });
    assert.equal(run.response("GET", `/users/${ME}/profile`, profile).outcome, "pass");
    assert.equal(run.response("GET", `/users/${OTHER}/profile`, { message: "Unknown User" }, 404).outcome, "pass");
});

test("OverrideForumDefaults changes forums wherever they come from", () => {
    const run = start(overrideForumDefaults, { defaultLayout: "2", defaultSortOrder: "1" });
    const forum = { id: "1", type: 15, default_forum_layout: 0, default_sort_order: null }, changed = { ...forum, default_forum_layout: 2, default_sort_order: 1 };
    const text = { id: "2", type: 0 }, guild = { id: GUILD, channels: [forum, text] };
    assert.deepEqual(run.signIn(ME, { guilds: [guild, { id: "3", unavailable: true }] }).d.guilds[0].channels, [changed, text]);
    assert.deepEqual(run.dispatch("GUILD_CREATE", guild).d.channels, [changed, text]);
    assert.deepEqual(run.dispatch("CHANNEL_UPDATE", forum).d, changed);
    assert.equal(run.dispatch("CHANNEL_CREATE", text).outcome, "pass");
    assert.ok(!("default_forum_layout" in run.dispatch("CHANNEL_CREATE", { id: "4", type: 16 }).d), "media channels have no layout");
});

test("NoBlockedMessages follows the list of blocked and ignored users", () => {
    const run = start(noBlockedMessages);
    const isShown = (id: unknown) => run.dispatch("MESSAGE_CREATE", message("x", { author: { id } })).outcome === "pass";
    run.signIn(ME, { relationships: [{ id: BigInt(OTHER), type: 2 }, { id: FRIEND, type: 1, user_ignored: true }] });
    assert.deepEqual([isShown(OTHER), isShown(FRIEND), isShown("5")], [false, false, true]);
    run.set("applyToIgnoredUsers", false);
    assert.ok(isShown(FRIEND));
    run.dispatch("RELATIONSHIP_REMOVE", { id: OTHER, type: 2 });
    run.dispatch("RELATIONSHIP_ADD", { id: "5", type: 2 });
    assert.deepEqual([isShown(OTHER), isShown("5")], [true, false]);
});

const link = `https://discord.com/channels/${GUILD}/${CHANNEL}/${LINKED}`;
const lookup = `GET ${MESSAGES}?limit=1&around=${LINKED}`;

test("MessageLinkEmbeds adds a preview once it is loaded, and at once after that", async () => {
    const run = start(messageLinkEmbeds);
    run.signIn(ME, { guilds: [{ id: GUILD }] });
    run.answers[lookup] = [message("the original", { id: LINKED, timestamp: "2025-01-01T00:00:00Z", attachments: [{ content_type: "image/png", url: "u", proxy_url: "p", width: 1, height: 2 }, {}] })];

    run.dispatch("MESSAGE_CREATE", message(`see ${link}`));
    await run.pass();
    assert.deepEqual(run.calls, [], "nobody is looking at this channel");

    assert.equal(run.response("GET", MESSAGES, [message(`see ${link} ${link}`)]).outcome, "pass");
    await run.pass();
    assert.deepEqual(run.calls.map(({ call }) => call), [lookup]);
    const [{ t, d }] = run.dispatched;
    assert.equal(t, "MESSAGE_UPDATE");
    assert.equal(d.content, `see ${link} ${link}`);
    assert.deepEqual(d.embeds, [{
        type: "rich", url: link, author: { name: "someone" }, description: `the original\n-# 1 more attachment(s)\n-# <#${CHANNEL}>`,
        timestamp: "2025-01-01T00:00:00Z", image: { url: "u", proxy_url: "p", width: 1, height: 2 }
    }]);

    assert.equal(run.dispatch("MESSAGE_CREATE", message(link, { id: "8" })).d.embeds.length, 1);
    assert.equal(run.calls.length, 1);
});

test("MessageLinkEmbeds asks for nothing it cannot or should not show", async () => {
    const run = start(messageLinkEmbeds, { idList: OTHER });
    run.signIn(ME, { guilds: [{ id: GUILD }] });
    const from = (content: string, author = FRIEND) => run.response("GET", MESSAGES, [message(content, { author: user(author) })]);
    from(link, OTHER);
    from(`<${link}>`);
    from(link.replace(GUILD, "200000000000000009"));
    // A channel that is in another server than the link says
    run.dispatch("CHANNEL_CREATE", { id: "200000000000000011", type: 0, guild_id: "200000000000000010" });
    from(link.replace(/(\d+)\/(\d+)\/(\d+)/, "$1/200000000000000011/$3"));
    await run.pass();
    assert.deepEqual(run.calls, []);

    from(link);
    await run.pass();
    from(link);
    await run.pass();
    assert.equal(run.calls.length, 1, "a message that is gone is not asked for again");
    assert.deepEqual(run.dispatched, []);
});

test("MessageLinkEmbeds waits when Discord limits its requests", async () => {
    const run = start(messageLinkEmbeds);
    run.signIn(ME, { guilds: [{ id: GUILD }] });
    run.answers[lookup] = 429;
    const open = () => run.response("GET", MESSAGES, [message(link)]);
    open();
    await run.pass();
    open();
    await run.pass(59_999);
    open();
    await run.pass(1);
    assert.equal(run.calls.length, 1);
    open();
    await run.pass();
    assert.equal(run.calls.length, 2);
});

test("MessageLinkEmbeds shows no deleted message and the newest text of an edited one", async () => {
    const run = start(messageLinkEmbeds);
    run.signIn(ME, { guilds: [{ id: GUILD }] });
    const preview = () => (run.response("GET", MESSAGES, [message(link)]).body as any)[0].embeds?.[0]?.description.split("\n")[0];
    run.response("GET", MESSAGES, [message("first", { id: LINKED })]);
    assert.equal(preview(), "first");
    run.dispatch("MESSAGE_UPDATE", message("second", { id: BigInt(LINKED), channel_id: BigInt(CHANNEL) }));
    assert.equal(preview(), "second");
    run.dispatch("MESSAGE_DELETE", { id: BigInt(LINKED), channel_id: BigInt(CHANNEL) });
    assert.equal(preview(), undefined);
    await run.pass();
    assert.deepEqual(run.calls, []);
});

test("a preview does not bring back an older version or a deleted message", async () => {
    const run = start(messageLinkEmbeds);
    run.signIn(ME, { guilds: [{ id: GUILD }] });
    run.answers[lookup] = [message("the original", { id: LINKED })];
    run.response("GET", MESSAGES, [message(link), message(link, { id: "8" })]);
    run.dispatch("MESSAGE_UPDATE", message(`new ${link}`));
    run.dispatch("MESSAGE_DELETE", { id: "8", channel_id: CHANNEL });
    await run.pass();
    assert.deepEqual(run.dispatched.map(({ d }) => [d.id, d.content, d.embeds.length]), [[MESSAGE, `new ${link}`, 1]]);
});

test("a second lookup that fails is no unhandled error", async () => {
    // The second video fails for now, is asked for again once the first is shown, and then the connection is gone
    let asked = 0;
    fakeFetch(url => {
        if (url.endsWith("ddddddddddd")) return { body: { titles: [{ title: "calm", votes: 0 }] } };
        if (++asked > 1) throw new Error("offline");
        return { status: 500 };
    });
    const errors: unknown[] = [];
    const note = (error: unknown) => void errors.push(error);
    process.on("unhandledRejection", note);
    const run = start(dearrow);
    const embeds = ["ddddddddddd", "eeeeeeeeeee"].map(id => ({ provider: { name: "YouTube" }, video: { url: `https://www.youtube.com/embed/${id}` } }));
    run.response("GET", MESSAGES, [message("a", { embeds })]);
    await run.pass();
    await run.pass();
    process.off("unhandledRejection", note);
    assert.equal(run.dispatched[0].d.embeds[0].title, "calm");
    assert.deepEqual(errors, []);
});

test("a preview for the history has ids that fit the connection, before any message arrived", async () => {
    const fits = async (plugin: typeof messageLinkEmbeds | typeof dearrow, body: unknown) => {
        const run = start(plugin);
        run.dispatch("READY", { user: { id: BigInt(ME) }, session_id: "s", guilds: [{ id: BigInt(GUILD) }] });
        run.answers[lookup] = [message("the original", { id: LINKED })];
        run.response("GET", MESSAGES, [body]);
        await run.pass();
        return run.dispatched[0].d.id;
    };
    fakeFetch(() => ({ body: { titles: [{ title: "calm", votes: 0 }] } }));
    assert.equal(await fits(messageLinkEmbeds, message(link)), BigInt(MESSAGE));
    const embed = { provider: { name: "YouTube" }, video: { url: "https://www.youtube.com/embed/ccccccccccc" } };
    assert.equal(await fits(dearrow, message("a", { embeds: [embed] })), BigInt(MESSAGE));
});

test("Dearrow replaces titles and thumbnails of YouTube embeds", async () => {
    const fetched = fakeFetch(url => url.endsWith("aaaaaaaaaaa")
        ? { body: { titles: [{ title: "A >calm title", votes: 0 }], thumbnails: [{ votes: 1, original: false, timestamp: 4.5 }] } }
        : { status: 404 });
    const embed = (id: string) => ({ type: "video", title: "SHOCKING", provider: { name: "YouTube" }, video: { url: `https://www.youtube.com/embed/${id}` }, thumbnail: { proxy_url: "old" } });
    const run = start(dearrow);
    run.response("GET", MESSAGES, [message("a", { embeds: [embed("aaaaaaaaaaa")] }), message("b", { id: "8", embeds: [embed("bbbbbbbbbbb")] })]);
    await run.pass();
    assert.deepEqual(run.dispatched.map(({ d }) => [d.id, d.embeds[0].title, d.embeds[0].thumbnail.proxy_url]),
        [[MESSAGE, "A calm title", "https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=aaaaaaaaaaa&time=4.5"]]);

    run.set("replaceElements", "thumbnails");
    assert.equal(run.dispatch("MESSAGE_UPDATE", message("a", { embeds: [embed("aaaaaaaaaaa")] })).d.embeds[0].title, "SHOCKING");
    assert.equal(fetched.mock.callCount(), 2, "each video is looked up once");
});
