/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { runPlugin } from "../engine/testing.ts";
import homeTyping from "./homeTyping.ts";
import iRememberYou from "./iRememberYou.ts";

const id = (n: number) => String(320_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), BOB = id(3), OWNER = id(4), GUILD = id(10), CHANNEL = id(20), DM = id(21), OTHER_DM = id(22);
const READY = {
    users: [{ id: ANN, username: "ann", global_name: "Ann" }, { id: BOB, username: "bob" }, { id: OWNER, username: "olga" }],
    private_channels: [{ id: DM, type: 1, recipient_ids: [ANN] }, { id: OTHER_DM, type: 1, recipient_ids: [BOB] }],
    guilds: [{ id: GUILD, properties: { name: "Garden", owner_id: OWNER }, channels: [{ id: CHANNEL, type: 0, name: "x" }] }],
    relationships: [] as unknown[]
};

function signedIn(plugin: typeof homeTyping | typeof iRememberYou, ready = READY) {
    const t = runPlugin(plugin as any);
    t.signIn(ME, ready);
    return t;
}

test("HomeTyping shows who types in direct messages until they stop or write", async () => {
    const t = signedIn(homeTyping), text = () => t.overlay["HomeTyping/typing"]?.text;
    t.dispatch("TYPING_START", { channel_id: DM, user_id: ANN });
    assert.equal(text(), "Ann is typing to you");
    t.dispatch("TYPING_START", { channel_id: OTHER_DM, user_id: BOB });
    assert.equal(text(), "Ann is typing to you\nbob is typing to you");
    t.dispatch("MESSAGE_CREATE", { id: id(30), channel_id: DM, author: { id: ANN } });
    assert.equal(text(), "bob is typing to you");
    await t.pass(9000);
    t.dispatch("TYPING_START", { channel_id: OTHER_DM, user_id: BOB });
    await t.pass(9000);
    assert.equal(text(), "bob is typing to you");
    await t.pass(1000);
    assert.equal(text(), undefined);
    assert.deepEqual([t.calls, t.sent], [[], []]);
});

test("HomeTyping leaves out servers, yourself, blocked people and the open chat", () => {
    const t = signedIn(homeTyping, { ...READY, relationships: [{ id: BOB, type: 2 }] });
    t.dispatch("TYPING_START", { channel_id: CHANNEL, user_id: ANN, guild_id: GUILD });
    t.dispatch("TYPING_START", { channel_id: DM, user_id: ME });
    t.dispatch("TYPING_START", { channel_id: OTHER_DM, user_id: BOB });
    t.dispatch("CHANNEL_CREATE", { id: id(23), type: 1, recipients: [{ id: id(7), username: "stranger" }], is_message_request: true });
    t.dispatch("TYPING_START", { channel_id: id(23), user_id: id(7) });
    assert.deepEqual(t.overlay, {});
    t.dispatch("TYPING_START", { channel_id: DM, user_id: ANN });
    assert.equal(Object.keys(t.overlay).length, 1);
    t.request("GET", `/channels/${DM}/messages`);
    assert.deepEqual(t.overlay, {});
});

test("IRememberYou keeps the people in your own messages and server owners, and asks Discord for nothing", async () => {
    const t = signedIn(iRememberYou);
    const say = (author: string, more: object) => t.dispatch("MESSAGE_CREATE", { id: id(31), channel_id: CHANNEL, guild_id: GUILD, author: { id: author }, content: "secret text", mentions: [], ...more });
    say(ME, { mentions: [{ id: ANN, username: "ann" }, { id: id(5), username: "robot", bot: true }], referenced_message: { author: { id: BOB, username: "bob" } } });
    say(ANN, { mentions: [{ id: id(6), username: "stranger" }] });
    const all = (await t.command(".remembered"))!.content;
    assert.deepEqual(all.split("\n"), [
        `\`ann\` (${ANN}), Garden, 2025-12-24`, `\`bob\` (${BOB}), Garden, 2025-12-24`, `\`olga\` (${OWNER}), owner of Garden`
    ]);
    assert.match((await t.command(".remembered olg"))!.content, /^`olga`/);
    assert.match((await t.command(".remembered nobody"))!.content, /Nobody in the list/);
    await t.pass(5000);
    assert.equal(t.saved.IRememberYou[`people of ${ME}`].length, 3);
    assert.doesNotMatch(JSON.stringify(t.saved), /secret/);
    assert.deepEqual([t.calls, t.sent], [[], []]);
});

test("IRememberYou remembers direct messages, and keeps apart where you met and what someone owns", async () => {
    const t = signedIn(iRememberYou);
    t.dispatch("MESSAGE_CREATE", { id: id(32), channel_id: DM, author: { id: ME }, content: "hi", mentions: [{ id: OWNER, username: "olga" }] });
    assert.equal((await t.command(".remembered ann"))!.content, `\`ann\` (${ANN}), direct message, 2025-12-24`);
    assert.equal((await t.command(".remembered garden"))!.content, `\`olga\` (${OWNER}), direct message, 2025-12-24, owner of Garden`);
});

test("IRememberYou finds the owners when it is switched on during a session", async () => {
    const t = runPlugin(iRememberYou);
    t.set("enabled", false);
    t.signIn(ME, READY);
    t.set("enabled", true);
    assert.match((await t.command(".remembered"))!.content, /olga.*owner of Garden/);
});

test("IRememberYou keeps the list for the next start, and clear empties it", async () => {
    const t = runPlugin(iRememberYou);
    t.saved.IRememberYou = { [`people of ${ME}`]: [[ANN, { name: "ann", server: null, day: "2025-01-01" }]] };
    t.signIn(ME);
    assert.equal((await t.command(".remembered"))!.content, `\`ann\` (${ANN}), direct message, 2025-01-01`);
    await t.command(".remembered clear");
    assert.deepEqual(t.saved.IRememberYou, { [`people of ${ME}`]: [] });
    assert.match((await t.command(".remembered"))!.content, /Nobody is in the list yet/);
});
