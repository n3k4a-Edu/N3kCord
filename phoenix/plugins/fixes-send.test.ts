/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { NOW, runPlugin } from "../engine/testing.ts";
import customCommands from "./customCommands.ts";
import customRpc from "./customRpc.ts";
import musicRichPresence from "./musicRichPresence.ts";
import noReplyMention from "./noReplyMention.ts";

const id = (n: number) => String(300_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), GUILD = id(10), CHANNEL = id(20), MESSAGE = id(30), ROLE = id(40);
const MESSAGES = `/channels/${CHANNEL}/messages`;
const HOUR = 3_600_000;
const PRESENCE = { status: "online", since: 0, activities: [], afk: false };

afterEach(() => mock.restoreAll());

test("CustomCommands keeps the quotes, line breaks and spaces of the last argument", () => {
    const t = runPlugin(customCommands, { commands: "say = Note: {{text}}\ngreet = {{user}} is {{mood=great}}: {{text=x}}" });
    const send = (content: string) => t.request("POST", MESSAGES, { content }).body.content;
    assert.equal(send('.say He said "hi there"\n   x  y'), 'Note: He said "hi there"\n   x  y');
    assert.equal(send('.say "hi there" she said'), 'Note: "hi there" she said');
    assert.equal(send('.say "hi there"'), "Note: hi there");
    assert.equal(send('.greet "Ann B" one mood="so so" "two"\nx=3 four'), 'Ann B is so so: one "two"\nx=3 four');
    assert.equal(send('.greet mood=sad Ann "one  two"'), "Ann is sad: one  two");
    assert.equal(send(".greet Ann sad one\ntwo mood=x"), "Ann is x: sad one\ntwo");
});

test("NoReplyMention knows the roles of authors in the history of a channel", () => {
    const message = { id: MESSAGE, channel_id: CHANNEL, author: { id: ANN, username: "ann" }, content: "" };
    const reply = { content: "hi", message_reference: { channel_id: CHANNEL, message_id: MESSAGE } };
    const start = (shouldPingListed: string, member?: object) => {
        const t = runPlugin(noReplyMention, { roleList: ROLE, shouldPingListed });
        t.signIn(ME, { guilds: [{ id: GUILD, properties: { name: "Guild" }, roles: [], channels: [{ id: CHANNEL, type: 0, name: "chat" }] }] });
        if (member) t.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [{ user: message.author, ...member }] });
        return t;
    };
    const isPinged = (t: ReturnType<typeof start>) => t.request("POST", MESSAGES, reply).body.allowed_mentions?.replied_user !== false;
    for (const [mode, whenListed] of [["only", true], ["except", false]] as const) {
        const known = start(mode, { roles: [ROLE] });
        known.response("GET", MESSAGES, [message]);
        assert.equal(isPinged(known), whenListed, `${mode}, from the member`);

        const live = start(mode);
        live.dispatch("MESSAGE_CREATE", { ...message, member: { roles: [ROLE] } });
        live.response("GET", MESSAGES, [message]);
        assert.equal(isPinged(live), whenListed, `${mode}, from the live message`);

        const unknown = start(mode);
        unknown.response("GET", MESSAGES, [message]);
        assert.equal(isPinged(unknown), !whenListed, `${mode}, of someone unknown`);
        assert.deepEqual([known, live, unknown].flatMap(t => [...t.calls, ...t.sent]), []);
    }
});

const APP = "1108588077900898414", ASSETS = `GET /oauth2/applications/${APP}/assets`, COVER = `POST /applications/${APP}/external-assets`;
const LOGOS = [{ id: "1", name: "lastfm-small" }, { id: "2", name: "lastfm-large" }, { id: "3", name: "placeholder" }];
const PATHS = [{ external_asset_path: "external/x" }];

/** Plays one track all the time. */
async function play(answers: Record<string, unknown>, settings: object = {}) {
    mock.method(globalThis, "fetch", async () => Response.json({
        recenttracks: { track: [{ "@attr": { nowplaying: "true" }, name: "Song", artist: { "#text": "Artist" }, album: { "#text": "Album" }, image: [{ size: "large", "#text": "https://img/cover.png" }] }] }
    }));
    const t = runPlugin(musicRichPresence, { username: "me", apiKey: "k", ...settings });
    Object.assign(t.answers, answers);
    t.signIn(ME);
    t.send(3, PRESENCE);
    await t.pass(1);
    await t.pass();
    return t;
}
async function poll(t: Awaited<ReturnType<typeof play>>, times: number) {
    for (let i = 0; i < times; i++) {
        await t.pass(16_000);
        await t.pass();
    }
}
const imagesOf = (t: Awaited<ReturnType<typeof play>>) => t.sent.map(({ d }) => {
    const { large_image, small_image } = (d as any).activities[0].assets;
    return [large_image, small_image];
});
const countOf = (t: Awaited<ReturnType<typeof play>>, call: string) => t.calls.filter(other => other.call === call).length;

test("MusicRichPresence asks again for images that Discord refused for now, and shows them", async () => {
    // The 429 stops all requests of plugins for a minute, so the logos are not asked for either
    const t = await play({ [ASSETS]: LOGOS, [COVER]: 429 });
    t.answers[COVER] = PATHS;
    await poll(t, 20);
    assert.deepEqual(imagesOf(t), [[undefined, undefined], ["mp:external/x", "1"]]);
    assert.deepEqual([countOf(t, ASSETS), countOf(t, COVER)], [1, 2]);
});

test("MusicRichPresence only asks again for the image that is missing", async () => {
    const t = await play({ [ASSETS]: LOGOS, [COVER]: 503 });
    t.answers[COVER] = PATHS;
    await poll(t, 20);
    assert.deepEqual(imagesOf(t), [["2", undefined], ["mp:external/x", "1"]]);
    assert.deepEqual([countOf(t, ASSETS), countOf(t, COVER)], [1, 2]);
});

test("MusicRichPresence stops asking after five more tries, and at once when Discord does not want the image", async () => {
    for (const [status, count] of [[503, 6], [400, 1], [404, 1]]) {
        const t = await play({ [ASSETS]: LOGOS, [COVER]: status });
        await poll(t, 100);
        assert.deepEqual([countOf(t, COVER), countOf(t, ASSETS), t.sent.length], [count, 1, 1], String(status));
    }
    // A refused image is not asked for again because of the other one
    const t = await play({ [ASSETS]: 503, [COVER]: 400 }, { missingArt: "placeholder" });
    await poll(t, 100);
    assert.deepEqual([countOf(t, COVER), countOf(t, ASSETS)], [1, 6]);
});

const startOf = (t: { send(op: number, d: unknown): { d: any; }; }) => t.send(3, PRESENCE).d.activities[0].timestamps.start;

test("CustomRPC keeps its elapsed time when the client signs in again", async () => {
    const t = runPlugin(customRpc, { appName: "Mine", timestampMode: "now" });
    t.signIn(ME);
    await t.pass();
    assert.equal(startOf(t), NOW);
    await t.pass(HOUR);
    t.signIn(ME);
    await t.pass();
    assert.equal(startOf(t), NOW, "on the same connection");
    const next = t.connect();
    next.signIn(ME);
    await t.pass();
    assert.equal(startOf(next), NOW, "on a new connection");
    t.set("details", "x");
    await t.pass(1000);
    assert.equal(startOf(next), NOW + HOUR + 1000, "changed settings start it again");
});

test("CustomRPC counts the time of day from the last midnight when the client signs in on another day", async () => {
    const t = runPlugin(customRpc, { appName: "Mine", timestampMode: "time" });
    t.signIn(ME);
    await t.pass(24 * HOUR);
    t.signIn(ME);
    await t.pass();
    assert.equal(startOf(t), new Date(NOW + 24 * HOUR).setHours(0, 0, 0, 0));
});
