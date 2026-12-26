/*
 * N3kCord, a fork of Vencord
 * Copyright (c) 2026 n3k4a-Edu and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { runPlugin } from "../engine/testing.ts";
import type { Context, PhoenixPlugin } from "../engine/types.ts";
import blurNsfw from "./blurNsfw.ts";
import editUsers from "./editUsers.ts";
import ircColors from "./ircColors.ts";
import messageLogger from "./messageLogger.ts";
import relationshipNotifier from "./relationshipNotifier.ts";
import { colorRoleId, isColorRole } from "./shared/colors.ts";
import superReactionTweaks from "./superReactionTweaks.ts";

const id = (n: number) => String(310_000_000_000_000_000n + BigInt(n));
const ME = id(1), ANN = id(2), GUILD = id(10), CHANNEL = id(20), GROUP = id(22), MESSAGE = id(30);
const partial = (changes: object = {}) => ({ id: GUILD, data_mode: "partial", properties: { name: "Quiet", owner_id: ANN }, partial_updates: { channels: [], ...changes } });

// What BlurNSFW knows about channels stays for all tests, so each of them has its own
const channel = (channelId: string, nsfw: boolean, more: object = {}) => ({ id: channelId, type: 0, name: "x", position: 1, parent_id: null, nsfw, ...more });
const picture = (channel_id: string, more: object = {}) => ({ id: MESSAGE, type: 0, channel_id, content: "", attachments: [{ id: "1", width: 10, height: 10, flags: 0 }], ...more });
const flagsOf = (message: any) => message.attachments[0].flags;

function blur(settings = {}) {
    const t = runPlugin(blurNsfw, settings);
    t.signIn(ME, { guilds: [partial()], private_channels: [{ id: id(100), type: 1, recipient_ids: [ANN] }] });
    return Object.assign(t, {
        open: async (channelId: string, status = 200) => {
            const opened = t.responseLater("GET", `/channels/${channelId}/messages`, status === 200 ? [picture(channelId)] : { message: "Missing Access" }, status);
            await t.pass();
            const { body } = await opened;
            return status === 200 ? flagsOf(body[0]) : null;
        },
        asked: () => t.calls.splice(0).map(({ call }) => call)
    });
}

test("BlurNSFW looks up a channel that Discord did not send, once", async () => {
    const t = blur(), NSFW = id(101), SAFE = id(102);
    t.answers[`GET /channels/${NSFW}`] = channel(NSFW, true);
    t.answers[`GET /channels/${SAFE}`] = channel(SAFE, false);
    assert.deepEqual([await t.open(NSFW), await t.open(NSFW), await t.open(SAFE), await t.open(SAFE)], [8, 8, 0, 0]);
    assert.deepEqual(t.asked(), [`GET /channels/${NSFW}`, `GET /channels/${SAFE}`]);
    assert.equal(flagsOf(t.dispatch("MESSAGE_CREATE", picture(NSFW)).d), 8);
});

test("BlurNSFW looks up the channel of a thread, also when a message has the id of the thread", async () => {
    const t = blur(), PARENT = id(103), THREAD = id(104);
    t.answers[`GET /channels/${THREAD}`] = { id: THREAD, type: 11, parent_id: PARENT };
    t.answers[`GET /channels/${PARENT}`] = channel(PARENT, true);
    t.dispatch("MESSAGE_CREATE", picture(THREAD, { id: THREAD, position: 0 }));
    assert.deepEqual([await t.open(THREAD), await t.open(THREAD)], [8, 8]);
    assert.deepEqual(t.asked(), [`GET /channels/${THREAD}`, `GET /channels/${PARENT}`]);
});

test("BlurNSFW covers a channel that it may not look up, and asks only once", async () => {
    const t = blur(), REFUSED = id(105);
    t.answers[`GET /channels/${REFUSED}`] = 403;
    assert.equal(await t.open(REFUSED), 8);
    assert.equal(flagsOf(t.dispatch("MESSAGE_CREATE", picture(REFUSED)).d), 8);
    await t.pass(2 * 60 * 60_000);
    assert.equal(await t.open(REFUSED), 8);
    assert.deepEqual(t.asked(), [`GET /channels/${REFUSED}`]);
    t.dispatch("CHANNEL_UPDATE", channel(REFUSED, false));
    assert.equal(await t.open(REFUSED), 0);
});

test("BlurNSFW covers the pictures when the lookup takes too long, until it is there", async () => {
    const t = blur(), SLOW = id(106);
    let answer!: (reply: object) => void;
    t.hub.request({ method: "GET", route: "/", query: new URLSearchParams(), body: null }, () => new Promise<any>(resolve => void (answer = resolve)));
    const response = { method: "GET", route: `/channels/${SLOW}/messages`, query: new URLSearchParams(), status: 200, body: [picture(SLOW)] as any };
    const outcome = t.hub.response(response, () => new Promise<any>(resolve => void (answer = resolve)));
    await t.pass(3000);
    assert.equal(await outcome, "changed");
    assert.equal(flagsOf(response.body[0]), 8);
    answer({ status: 200, body: channel(SLOW, false) });
    await t.pass();
    assert.equal(t.dispatch("MESSAGE_CREATE", picture(SLOW)).outcome, "pass");
});

test("BlurNSFW asks nothing about direct messages, or when there is nothing to cover", async () => {
    const t = blur(), LATE_DM = id(107);
    t.dispatch("READY_SUPPLEMENTAL", { lazy_private_channels: [{ id: LATE_DM, type: 3, recipient_ids: [ANN] }] });
    assert.deepEqual([await t.open(id(100)), await t.open(LATE_DM), await t.open(id(108), 403)], [0, 0, null]);
    assert.equal(t.response("GET", `/channels/${id(109)}/messages`, [picture(id(109), { attachments: [] })]).outcome, "pass");
    assert.deepEqual(t.asked(), []);
});

const pals = { id: GROUP, type: 3, name: "Pals", recipient_ids: [ANN] };
/** Signs in with a group, and then again without it in READY. */
function withoutGroup(settings = {}) {
    const t = runPlugin(relationshipNotifier, settings);
    t.signIn(ME, { private_channels: [pals] });
    t.close();
    const next = t.connect();
    next.signIn(ME, { private_channels: [] });
    return { t, next, texts: () => t.notifications.splice(0).map(({ body }) => body), saved: () => Object.values(t.saved.RelationshipNotifier[`state of ${ME}`].groups) };
}

test("RelationshipNotifier waits for the groups that Discord sends later", async () => {
    const { t, next, texts, saved } = withoutGroup();
    await t.pass(1000);
    assert.deepEqual([texts(), saved()], [[], ["Pals"]]);
    next.dispatch("READY_SUPPLEMENTAL", { guilds: [], lazy_private_channels: [pals] });
    await t.pass(1000);
    assert.deepEqual([texts(), saved()], [[], ["Pals"]]);
    next.dispatch("CHANNEL_DELETE", { id: GROUP, type: 3 });
    assert.deepEqual(texts(), ["You were removed from the group Pals."]);
});

test("RelationshipNotifier tells about a group that did not come later either, once", async () => {
    const { t, next, texts, saved } = withoutGroup();
    next.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
    next.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
    await t.pass(1000);
    assert.deepEqual([texts(), saved()], [["You are no longer in the group Pals."], []]);

    const off = withoutGroup({ offlineRemovals: false });
    off.next.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
    await off.t.pass(1000);
    assert.deepEqual([off.texts(), off.saved()], [[], []]);
});

test("RelationshipNotifier believes an event about a group before the later ones came", () => {
    for (const [event, expected] of [["CHANNEL_CREATE", []], ["CHANNEL_UPDATE", []], ["CHANNEL_DELETE", ["You were removed from the group Pals."]]] as const) {
        const { next, texts } = withoutGroup();
        next.dispatch(event, pals);
        next.dispatch("READY_SUPPLEMENTAL", { guilds: [] });
        assert.deepEqual(texts(), expected, event);
    }
});

test("only READY and GUILD_CREATE make a partial server complete", () => {
    let context!: Context;
    const plugin: PhoenixPlugin<any> = { name: "Test", description: "", authors: [], needsCache: true, start: started => void (context = started) };
    const t = runPlugin(plugin), isComplete = () => context.cache.guilds.get(GUILD)!.isComplete;
    t.signIn(ME, { guilds: [partial()] });
    assert.equal(isComplete(), false);
    t.dispatch("GUILD_UPDATE", { id: GUILD, name: "New", roles: [] });
    assert.equal(isComplete(), false);
    t.dispatch("GUILD_CREATE", { id: GUILD, name: "New", roles: [], channels: [] });
    assert.equal(isComplete(), true);
    t.dispatch("GUILD_UPDATE", { id: GUILD, name: "Newer", roles: [] });
    assert.equal(isComplete(), true);
    t.dispatch("GUILD_UPDATE", { id: id(11), name: "Unknown", roles: [] });
    assert.equal(context.cache.guilds.get(id(11))!.isComplete, false);
});

test("IrcColors and EditUsers add their roles to partial servers", async () => {
    const role = { id: id(40), name: "Mod", position: 3, color: 0, permissions: "0" };
    const irc = runPlugin(ircColors);
    const [first, second, down] = irc.signIn(ME, { guilds: [partial({ roles: [role] }), { ...partial(), id: id(11), partial_updates: undefined }, { id: id(12), unavailable: true }] }).d.guilds;
    assert.deepEqual([first.partial_updates.roles.length, first.partial_updates.roles[0], first.roles], [37, role, undefined]);
    assert.ok(first.partial_updates.roles.slice(1).every((added: any) => isColorRole(added.id) && added.position === 0));
    assert.equal(second.partial_updates.roles.length, 36);
    assert.deepEqual(down, { id: id(12), unavailable: true });
    const { roles } = irc.dispatch("GUILD_MEMBERS_CHUNK", { guild_id: GUILD, members: [{ user: { id: ANN, username: "ann" }, roles: [] }] }).d.members[0];
    assert.ok(first.partial_updates.roles.some((added: any) => added.id === roles[0]));

    const edited = runPlugin(editUsers);
    await edited.command(`.edituser <@${ANN}> color=#0000ff`);
    assert.deepEqual(edited.signIn(ME, { guilds: [partial()] }).d.guilds[0].partial_updates.roles.map((added: any) => added.id), [colorRoleId(0xff)]);
});

test("MessageLogger shows a file that you removed from your own message only once the message is deleted", () => {
    const [a, b, c] = ["1", "2", "3"].map(file => ({ id: file, filename: `${file}.png` }));
    const t = runPlugin(messageLogger), own = (...attachments: object[]) => ({ id: MESSAGE, channel_id: CHANNEL, author: { id: ME, username: "me" }, content: "x", attachments });
    t.signIn(ME);
    t.dispatch("MESSAGE_CREATE", own(a, b, c));
    assert.deepEqual(t.dispatch("MESSAGE_UPDATE", own(b, c)), { outcome: "pass", d: own(b, c) });
    assert.deepEqual(t.dispatch("MESSAGE_UPDATE", own(c)), { outcome: "pass", d: own(c) });
    assert.deepEqual(t.response("GET", `/channels/${CHANNEL}/messages`, [own(c)]).body, [own(c)]);
    const { attachments } = t.dispatch("MESSAGE_DELETE", { id: MESSAGE, channel_id: CHANNEL }).d;
    assert.deepEqual(attachments.map((file: any) => file.id).sort(), ["1", "2", "3"]);
});

test("SuperReactionTweaks forgets the calmed reactions of messages that are loaded again", () => {
    const t = runPlugin(superReactionTweaks, { superReactionPlayingLimit: 0 }), OTHER = id(31);
    const reaction = (message_id: string) => ({ user_id: ANN, channel_id: CHANNEL, message_id, emoji: { id: null, name: "👍" }, burst: true, type: 1 });
    t.signIn(ME);
    for (const message of [MESSAGE, OTHER]) assert.equal(t.dispatch("MESSAGE_REACTION_ADD", reaction(message)).d.burst, false);
    t.response("GET", `/channels/${CHANNEL}/messages`, [{ id: MESSAGE }]);
    assert.deepEqual([MESSAGE, OTHER].map(message => t.dispatch("MESSAGE_REACTION_REMOVE", reaction(message)).d.burst), [true, false]);
});
